// xyOps Action Layer
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const Path = require('path');
const cp = require('child_process');
const os = require('os');
const tls = require('tls');
const async = require('async');
const Tools = require('pixl-tools');
const noop = function() {};

class Actions {
	
	logAction(level, msg, data) {
		// log debug msg with pseudo-component
		if (this.debugLevel(level)) {
			this.logger.set( 'component', 'Action' );
			this.logger.print({ category: 'debug', code: level, msg: msg, data: data });
		}
	}
	
	incrementDailyJobStats(job, conditions) {
		// increment daily stats for job, for a specific set of conditions
		var self = this;
		
		conditions.forEach( function(condition) {
			if (condition.match(/^\w+$/)) {
				// only update stats for standard (alphanumeric) conditions, not `tag:` ones
				self.updateDailyStat( 'job_' + condition, 1 );
				
				if (job.event) self.updateDailyCustomStat( `events.${job.event}.job_${condition}`, 1 );
				if (job.server) self.updateDailyCustomStat( `servers.${job.server}.job_${condition}`, 1 );
				if (job.category) self.updateDailyCustomStat( `categories.${job.category}.job_${condition}`, 1 );
				if (job.plugin) self.updateDailyCustomStat( `plugins.${job.plugin}.job_${condition}`, 1 );
				
				// also give credit to all groups server is in
				if (job.server && self.servers[job.server] && self.servers[job.server].groups) {
					self.servers[job.server].groups.forEach( function(group_id) {
						self.updateDailyCustomStat( `groups.${group_id}.job_${condition}`, 1 );
					} );
				}
			} // std condition
		}); // foreach condition
	}
	
	runJobActions(job, conditions, callback) {
		// fire a set of job actions that match a condition id or ids
		var self = this;
		var final_actions = [];
		if (!callback) callback = noop;
		if (typeof(conditions) == 'string') conditions = [conditions];
		
		// increment daily stats first, before filtering
		this.incrementDailyJobStats(job, conditions);
		
		if (job.test && job.test_conditions) {
			// filter by test conditions
			conditions = conditions.filter( cond => job.test_conditions.includes(cond) );
		}
		
		conditions.forEach( function(condition) {
			self.logAction(8, "Running job actions for condition: " + condition, { job_id: job.id });
			
			var actions = Tools.findObjects( job.actions || [], { condition, enabled: true } );
			if (actions.length) {
				self.logAction(9, "Found " + actions.length + " actions for " + condition, actions);
				final_actions = final_actions.concat(actions);
			}
			
			// fire universal system hooks matching condition (with `job_` prefix)
			// these happen in the background
			var hook_data = self.getJobHookData(job, { condition });
			self.fireSystemHook('job_' + condition, hook_data);
		}); // foreach condition
		
		// dedupe actions
		var temp_state = {};
		final_actions = final_actions.filter( function(action) {
			var key = action.type + '-';
			switch (action.type) {
				case 'email': 
					key += action.email; 
					if (action.users && Array.isArray(action.users)) key += action.users.join(',');
				break;
				case 'web_hook': key += action.web_hook; break;
				case 'run_event': key += action.event_id; break;
				case 'channel': key += action.channel_id; break;
				case 'plugin': key += action.plugin_id; break;
				case 'store': key += action.bucket_id; break;
				case 'fetch': key += action.bucket_id; break;
				case 'disable': break;
				case 'snapshot': break;
			}
			if (key in temp_state) return false; // dupe
			temp_state[key] = 1;
			return true;
		} );
		
		// filter out actions that already ran (master recovery)
		final_actions = final_actions.filter( function(action) {
			if ('code' in action) {
				self.logAction(9, "Action already ran, skipping it", { action, job_id: job.id });
				return false;
			}
			return true;
		});
		
		// run actions in parallel
		async.each( final_actions,
			function(action, callback) {
				self.runJobAction(job, action, callback);
			},
			function() {
				if (self.shut) return setImmediate(callback); // ensure async
				
				// wait for any instant actions to complete
				async.whilst(
					function() {
						return !!Tools.findObject( job.actions, { condition: 'instant', enabled: true, active: true } ) && !self.shut;
					},
					function(callback) {
						setTimeout( function() { callback(); }, 250 );
					},
					function() {
						setImmediate(callback); // ensure async
					}
				); // whilst
			}
		); // async.each
	}
	
	runJobAction(job, action, callback) {
		// execute job action
		var self = this;
		if (!callback) callback = noop;
		this.logAction(8, "Executing job action", { action, job_id: job.id });
		
		// log action to job meta/activity
		this.appendMetaLog(job, "Executing job " + action.condition + " action: " + action.type);
		
		// track performance per action
		action.date = Tools.timeNow();
		action.elapsed_ms = 0;
		var perf_start = performance.now();
		
		// basic checks
		if (!action || !Tools.isaHash(action)) {
			// should never happen
			action.code = 'type';
			action.description = "Malformed action (not an object)";
			this.logError('action', action.description, { action, job_id: job.id });
			return callback();
		}
		
		// prepare handler
		var func = 'runJobAction_' + action.type;
		if (!this[func]) {
			// should never happen
			action.code = 'type';
			action.description = "Unknown action type: " + action.type;
			this.logError('action', action.description, { action, job_id: job.id });
			return callback();
		}
		
		// if this is a workflow sub-job, update action node state in parent job
		var wf_node_state = null;
		var wf_conn_state = null;
		var wf_job = null;
		
		if (action.id && job.workflow && job.workflow.job) {
			wf_job = this.activeJobs[ job.workflow.job ];
			if (wf_job && wf_job.workflow && wf_job.workflow.state) {
				if (!wf_job.workflow.state[action.id]) wf_job.workflow.state[action.id] = {};
				wf_node_state = wf_job.workflow.state[action.id];
				wf_node_state.active = true;
				
				if (action.conn) {
					if (!wf_job.workflow.state[action.conn]) wf_job.workflow.state[action.conn] = {};
					wf_conn_state = wf_job.workflow.state[action.conn];
				}
				
				this.logWorkflow(wf_job, action.id, `Executing job #${job.id} ${action.condition} action: ${action.type}`);
			}
		} // workflow
		
		// call the action handler
		action.active = true;
		
		var finish = function() {
			if (self.shut) return callback();
			
			delete action.active;
			action.elapsed_ms = Math.floor( performance.now() - perf_start ); // this is milliseconds
			if (action.code) self.logError( action.type, action.description, { job: job.id } );
			else self.logAction( 8, action.type + ": " + action.description, { job: job.id } );
			
			// update workflow node state
			// note: for multiplex/repeat/split nodes, this clobbers (latter prevails)
			if (wf_node_state) {
				Tools.mergeHashInto(wf_node_state, action);
				wf_node_state.active = false;
				wf_node_state.completed = Tools.timeNow();
				wf_node_state.count = (wf_node_state.count || 0) + 1;
				if (wf_conn_state) wf_conn_state.completed = Tools.timeNow();
				self.doPageRestrictedBroadcast( 'Job?id=' + job.workflow.job, 'action_append', { action }, wf_job || job );
			} // workflow
			
			// notify appropriate page to refresh action table
			self.doPageRestrictedBroadcast( 'Job?id=' + job.id, 'action_append', { action }, job );
			
			callback();
		}; // finish
		
		// revalidate action, as it may have come from job
		if (!this.requireValidActions({ actions: [action] }, resp => action.description = resp.description)) {
			action.code = 'api';
			return finish();
		}
		
		// run it
		this[func](job, action, finish);
	}
	
	runJobAction_email(job, action, callback) {
		// send email for job action
		var self = this;
		if (!callback) callback = noop;
		if (!action.users) action.users = [];
		
		var mail_args = this.getJobHookData(job, action);
		mail_args.display.date_time = (new Date()).toString();
		
		// prep email template
		var template_name = '';
		if (action.template) template_name = action.template;
		else if (action.condition == 'start') template_name = 'job_start';
		else if (!job.completed) template_name = 'job_progress';
		else if (!job.code) template_name = 'job_success';
		else template_name = 'job_fail';
		
		// user may customize email body
		if (action.body) mail_args.body = action.body;
		
		// load users for action
		this.loadMultipleUsers( action.users, function(err, users) {
			// prepare recipient list
			var recips = users.map( function(user) { return user.email; } );
			if (action.email) recips.push( action.email );
			mail_args.email_to = recips.join(', ');
			
			if (!recips.length) {
				action.code = 0;
				action.description = "No recipients for email (skipping)";
				return callback();
			}
			
			self.appendMetaLog(job, "Sending email notification to: " + mail_args.email_to);
			
			// include the job log excerpt
			mail_args.log_excerpt = Tools.stripANSI( self.jobDetails[job.id].output || 'n/a' );
			mail_args.log_excerpt = mail_args.log_excerpt.replace(/(^|\n)\`\`\`/g, ''); // disallow breaking out of fenced code block
			mail_args.log_excerpt = mail_args.log_excerpt.trim() + "\n";
			
			// include user content
			mail_args.user_content = '';
			
			// Sections come first, in the same order as the Job Details page.
			// Their content is already rendered and safely encoded or sanitized by the conductor.
			if (Array.isArray(job.sections)) job.sections.forEach( function(section) {
				if (!section || !Tools.isaHash(section) || section.delete || (section.type != 'html') || (typeof(section.content) != 'string')) return;
				
				// Use a block wrapper so tables, lists and preformatted text retain their structure.
				mail_args.user_content += '<div><h4>' + self.encodeEntities(section.title || 'User Content') + '</h4>';
				mail_args.user_content += section.content;
				if (section.caption) mail_args.user_content += '<p><small>' + self.encodeEntities(section.caption) + '</small></p>';
				mail_args.user_content += '</div>\n\n';
			} );
			
			// Keep supporting legacy output after the new sections.
			if (job.table && job.table.header && job.table.rows && Array.isArray(job.table.rows)) {
				var ent_html = function(text) { return (''+text).replace(/\&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); };
				mail_args.user_content += '<table><thead><tr><th>' + job.table.header.map( ent_html ).join('</th><th>') + '</tr></thead><tbody>';
				job.table.rows.forEach( function(row) { mail_args.user_content += '<tr><td>' + row.map( ent_html ).join('</td><td>') + '</td></tr>'; } );
				mail_args.user_content += '</tbody></table>';
			}
			if (job.html && job.html.content) {
				mail_args.user_content += '<p>' + job.html.content + '</p>';
			}
			if (!mail_args.user_content) mail_args.user_content = 'n/a';
			
			// send mail
			self.sendFancyMail( template_name, mail_args, function(err, body, log) {
				if (err) {
					action.code = 'email';
					action.description = "Failed to send e-mail: " + mail_args.email_to + ": " + err;
				}
				else {
					action.code = 0;
					action.description = "Email sent successfully to: " + mail_args.email_to;
				}
				action.details = "";
				
				// include pixl-mail debug capture
				if (log && log.length) {
					action.details += "**Mailer Debug Log:**\n\n```text\n";
					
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
							
				callback();
			}); // sendFancyMail
		}); // loadMultipleUsers
	}
	
	runJobAction_web_hook(job, action, callback) {
		// fire off web hook for action
		var self = this;
		if (!callback) callback = noop;
		
		var hook_data = this.getJobHookData(job, action);
		this.appendMetaLog(job, "Firing web hook: #" + action.web_hook);
		this.logAction(9, "Firing job web hook for " + action.condition + ": " + action.web_hook);
		
		// allow action to append to the text param
		if (action.text && (typeof(action.text) == 'string') && action.text.length) {
			// expand only the supplied macros here, before secrets are added
			hook_data.text += " " + this.messageSub( action.text.trim(), hook_data, 'N/A', null, true );
		}
		
		this.fireWebHook(action.web_hook, hook_data, function(err, result) {
			if (err) {
				action.code = 'webhook';
				action.description = '' + err;
				action.details = '';
				return callback();
			}
			
			var { resp, data, perf, url, opts, code, description, details } = result;
			
			action.code = code;
			action.description = description;
			action.details = details;
			
			callback();
		}); // fireWebHook
	}
	
	runJobAction_run_event(job, action, callback) {
		// run event for action
		var self = this;
		var info = this.jobDetails[job.id];
		if (!callback) callback = noop;
		
		var event = Tools.findObject( this.events, { id: action.event_id } );
		if (!event) {
			action.code = 'event';
			action.description = "Event not found: " + action.event_id;
			return callback();
		}
		
		// make sure event has a manual trigger
		var trigger = Tools.findObject( event.triggers, { type: 'manual', enabled: true } );
		if (!trigger) {
			action.code = 'event';
			action.description = "Event does not allow manual job runs: " + action.event_id;
			return callback();
		}
		
		var new_job = this.copyEventForJob(event);
		
		// set new job source and parent
		new_job.source = 'action';
		new_job.parent = {
			job: job.id,
			event: job.event,
			code: job.code,
			description: job.description
		}
		new_job.input = {
			data: Tools.copyHash( info.data || {}, true ),
			files: Tools.copyHash( info.files || [], true )
		};
		
		// allow action to specify overrides for job (i.e. from workflow action)
		if (action.overrides) {
			['input', 'parent'].forEach( function(key) {
				if (action.overrides[key]) new_job[key] = Tools.copyHash( action.overrides[key], true );
			} );
		}
		
		// allow action to include previous job's raw output
		// (Note: Only works up to max_inline_job_log_size or 1MB)
		if (action.include_output) {
			new_job.input.data.text = info.output || '';
		}
		
		// if prev job had tickets, copy them over
		if (job.tickets && job.tickets.length) {
			new_job.tickets = [ ...job.tickets ];
		}
		
		// allow action to specify event param overrides
		if (action.params && event.fields) {
			if (!new_job.params) new_job.params = {};
			
			event.fields.forEach( function(field) {
				if (field.id in action.params) new_job.params[field.id] = action.params[field.id];
			} );
		}
		
		// preserve caller workflow params in parent for the child's launch-time macros
		// workflow jobs use their own params, even when nested in another workflow
		// keep workflow reserved for actual workflow definitions and membership
		if (job.workflow) {
			new_job.parent.params = Tools.copyHash(
				(job.type == 'workflow' ? job.params : job.workflow.params) || {}, true
			);
		}
		
		// set start node for workflows
		if (new_job.workflow && !new_job.workflow.start) new_job.workflow.start = trigger.id;
		
		// optional start delay
		if (action.start_delay) {
			new_job.state = 'start_delay';
			new_job.until = Tools.timeNow(true) + action.start_delay;
		}
		
		this.appendMetaLog(job, "Running custom event: " + event.title);
		this.logAction(6, "Running event for action: " + action.condition + ": " + event.title, new_job);
		
		this.enqueueLaunch(new_job, function(err, id) {
			if (err) {
				action.code = 'event';
				action.description = "Failed to launch event: " + (err.message || err);
				return callback();
			}
			
			action.code = 0;
			action.description = "Successfully launched job: " + id;
			action.loc = '#Job?id=' + id;
			
			// populate jobs array in current job
			if (!job.jobs) job.jobs = [];
			job.jobs.push({ id, reason: 'action' });
			
			callback();
		});
	}
	
	runJobAction_channel(job, action, callback) {
		// activate notification channel for action
		var self = this;
		if (!callback) callback = noop;
		
		var channel = Tools.findObject( this.channels, { id: action.channel_id } );
		if (!channel) {
			action.code = 'channel';
			action.description = "Notification Channel not found: " + action.channel_id;
			return callback();
		}
		if (!channel.enabled) {
			action.code = 'channel';
			action.description = "Notification Channel is disabled: " + action.channel_id;
			return callback();
		}
		
		// antiflood
		if (channel.max_per_day && (this.getDailyCustomStat(`channels.${channel.id}.invocations`) >= channel.max_per_day)) {
			action.code = 'channel';
			action.description = `Notification Channel has reached maximum daily limit: ${channel.id} (${channel.max_per_day}/day)`;
			return callback();
		}
		
		this.updateDailyCustomStat(`channels.${channel.id}.invocations`, 1);
		this.appendMetaLog(job, "Notifying channel: " + channel.title);
		this.logAction(6, "Notifying channel for action: " + action.condition + ": " + channel.title, channel);
		
		action.code = 0;
		action.description = "Successfully notified channel: " + action.channel_id;
		action.details = "";
		
		async.parallel(
			[
				function(callback) {
					// email
					if ((!channel.users || !channel.users.length) && !channel.email) return callback();
					var sub_action = Tools.mergeHashes(action, { type: 'email', users: channel.users, email: channel.email });
					
					self.runJobAction_email(job, sub_action, function() {
						if (sub_action.code) {
							action.code = sub_action.code;
							action.description = sub_action.description;
						}
						sub_action.details = "**Result:** " + sub_action.description + "\n\n" + (sub_action.details || '');
						if (sub_action.details) {
							if (action.details) action.details += "\n";
							action.details += "### Email Details:\n\n" + sub_action.details.trim() + "\n";
						}
						callback();
					});
				},
				function(callback) {
					// web hook
					if (!channel.web_hook) return callback();
					var sub_action = Tools.mergeHashes(action, { type: 'web_hook', web_hook: channel.web_hook });
					
					self.runJobAction_web_hook(job, sub_action, function() {
						if (sub_action.code) {
							action.code = sub_action.code;
							action.description = sub_action.description;
						}
						sub_action.details = "**Result:** " + sub_action.description + "\n\n" + (sub_action.details || '');
						if (sub_action.details) {
							if (action.details) action.details += "\n";
							action.details += "### Web Hook Details:\n\n" + sub_action.details.trim() + "\n";
						}
						callback();
					});
				},
				function(callback) {
					// run event
					if (!channel.run_event) return callback();
					var sub_action = Tools.mergeHashes(action, { type: 'run_event', event_id: channel.run_event });
					
					self.runJobAction_run_event(job, sub_action, function() {
						if (sub_action.code) {
							action.code = sub_action.code;
							action.description = sub_action.description;
						}
						sub_action.details = "**Result:** " + sub_action.description + "\n\n" + (sub_action.details || '');
						if (sub_action.details) {
							if (action.details) action.details += "\n";
							action.details += "### Event Details:\n\n" + sub_action.details.trim() + "\n";
						}
						callback();
					});
				},
				function(callback) {
					// send notification to specific users
					if (!channel.users || !channel.users.length) return callback();
					
					var hook_data = self.getJobHookData(job, action);
					var name_match = new RegExp( '^' + Tools.escapeRegExp( self.config.getPath('client.name') ) + "\\s+" );
					var text = hook_data.text.replace(/https?\:\/\/\S+/ig, '').replace(/\:\s*$/, '').replace(name_match, '');
					
					self.logAction(9, "Sending notification to users for " + action.condition, channel.users);
					
					channel.users.forEach( function(username) {
						self.doUserBroadcast(username, 'notify', {
							type: 'channel',
							channel: channel.id,
							message: text,
							sound: channel.sound || null,
							loc: '#Job?id=' + job.id
						});
					} ); // foreach user
					
					callback();
				}
			],
			callback
		); // async.parallel
	}
	
	runJobAction_suspend(job, action, callback) {
		// suspend job until user intervention
		var self = this;
		if (!callback) callback = noop;
		if (!action.users) action.users = [];
		
		if (action.sources && action.sources.length) {
			// consider job source before suspending
			var job_source = job.source;
			var temp_job = job;
			
			// walk out to topmost parent workflow to get actual source
			while ((job_source == 'workflow') && temp_job.workflow && temp_job.workflow.job && this.activeJobs[temp_job.workflow.job]) {
				temp_job = this.activeJobs[temp_job.workflow.job];
				job_source = temp_job.source;
			}
			
			if (!action.sources.includes(job_source)) {
				action.code = 0;
				action.description = "Skipped suspension due to job source: " + job_source;
				if (!action.details) action.details = "";
				return callback();
			}
		} // action.sources
		
		this.appendMetaLog(job, "Suspending job until manual user intervention.");
		this.logAction(6, "Suspending job: " + job.id, action);
		
		// we may be resuming a previous suspension (i.e. master recovery)
		var resume_sus = job.suspended || false;
		job.suspended = true;
		
		// notify all connected users that jobs have changed
		this.jobsChanged = true;
		
		if (!action.details) action.details = "";
		
		async.parallel(
			[
				function(callback) {
					// email
					if (resume_sus) return callback();
					if (!action.users.length && !action.email) return callback();
					var sub_action = Tools.mergeHashes(action, { type: 'email', template: 'job_suspended' });
					
					self.runJobAction_email(job, sub_action, function() {
						// if (sub_action.code) {
						// 	action.code = sub_action.code;
						// 	action.description = sub_action.description;
						// }
						sub_action.details = "**Result:** " + sub_action.description + "\n\n" + (sub_action.details || '');
						if (sub_action.details) {
							if (action.details) action.details += "\n";
							action.details += "### Email Details:\n\n" + sub_action.details.trim() + "\n";
						}
						callback();
					});
				},
				function(callback) {
					// web hook
					if (resume_sus) return callback();
					if (!action.web_hook) return callback();
					var sub_action = Tools.mergeHashes(action, { type: 'web_hook', template: 'job_suspended' });
					
					self.runJobAction_web_hook(job, sub_action, function() {
						// if (sub_action.code) {
						// 	action.code = sub_action.code;
						// 	action.description = sub_action.description;
						// }
						sub_action.details = "**Result:** " + sub_action.description + "\n\n" + (sub_action.details || '');
						if (sub_action.details) {
							if (action.details) action.details += "\n";
							action.details += "### Web Hook Details:\n\n" + sub_action.details.trim() + "\n";
						}
						callback();
					});
				},
				function(callback) {
					// wait for user intervention
					async.whilst(
						function () {
							return !!job.suspended && !self.shut;
						},
						function (callback) {
							setTimeout( function() { callback(); }, 250 );
						},
						function() {
							// user resumed job or server shutdown
							if (self.shut) return callback();
							
							self.appendMetaLog(job, "Resuming job after user intervention.");
							self.logAction(6, "Resuming job: " + job.id);
							
							action.code = 0;
							action.description = "Successfully suspended and resumed job.";
							
							callback();
						}
					); // whilst
				}
			],
			callback
		); // async.parallel
	}
	
	runJobAction_tag(job, action, callback) {
		// add one or more tags to the job
		if (!callback) callback = noop;
		
		this.appendMetaLog(job, "Adding tags to job: {" + action.tags.join(', ') + "}");
		if (!job.tags) job.tags = [];
		job.tags = job.tags.concat( action.tags );
		
		action.code = 0;
		action.description = "Successfully added tags.";
		callback();
	}
	
	runJobAction_label(job, action, callback) {
		// add a custom label to the job
		if (!callback) callback = noop;
		var hook_args = this.getJobHookData(job, action);
		var label = this.messageSub( String(action.label), hook_args, 'n/a' ).replace(/<[^>]*>/g, '');
		
		this.appendMetaLog(job, `Applying label to job: ${label}`);
		job.label = label;
		
		action.code = 0;
		action.description = "Successfully applied label.";
		callback();
	}
	
	runJobAction_disable(job, action, callback) {
		// disable the event for action
		if (!callback) callback = noop;
		
		this.appendMetaLog(job, "Disabling event for action");
		if (!job.update_event) job.update_event = {};
		job.update_event.enabled = false;
		
		action.code = 0;
		action.description = "Successfully disabled event.";
		action.loc = '#Events?id=' + job.event;
		callback();
	}
	
	runJobAction_delete(job, action, callback) {
		// delete the event for action
		if (!callback) callback = noop;
		
		this.appendMetaLog(job, "Deleting event for action");
		if (!job.delete_event) job.delete_event = true;
		
		action.code = 0;
		action.description = "Successfully deleted event.";
		callback();
	}
	
	runJobAction_snapshot(job, action, callback) {
		// take a snapshot of the server for action
		var self = this;
		if (!callback) callback = noop;
		
		if (!job.server) {
			action.code = 'snapshot';
			action.description = "Failed to take snapshot: No server selected for job.";
			return callback();
		}
		
		this.appendMetaLog(job, "Taking snapshot of server: #" + job.server);
		
		this.createSnapshot(job.server, { source: 'job' }, function(err, id) {
			if (err) {
				action.code = 'snapshot';
				action.description = "Failed to take snapshot: " + err;
			}
			else {
				action.code = 0;
				action.description = "Succesfully took snapshot of server: " + job.server;
				action.loc = '#Snapshots?id=' + id;
			}
			callback();
		});
	}
	
	runJobAction_store(job, action, callback) {
		// store job data and/or files to bucket
		var self = this;
		var info = this.jobDetails[job.id];
		if (!callback) callback = noop;
		
		var bucket = Tools.findObject( this.buckets, { id: action.bucket_id } );
		if (!bucket) {
			action.code = 'bucket';
			action.description = "Bucket not found: " + action.bucket_id;
			return callback();
		}
		
		var what = action.bucket_sync.replace(/_/g, ' ');
		this.appendMetaLog(job, `Storing ${what} to bucket: ${bucket.title} (#${bucket.id})`);
		
		var bucket_path = 'buckets/' + bucket.id;
		var bucket_data = null;
		var bucket_files = null;
		var matched_files = null;
		
		action.details = "";
		action.details += "### Store Bucket Details:\n\n";
		action.details += "- **Bucket Title:** " + bucket.title + "\n";
		action.details += "- **Bucket ID:** `" + bucket.id + "`\n";
		action.details += "- **Store:** " + what + "\n";
		
		action.details += "\n";
		action.details += "### Action Log:\n\n";
		
		async.series([
			function(callback) {
				// lock bucket
				self.storage.lock( bucket_path, true, callback );
			},
			function(callback) {
				// load bucket files if needed
				if (!action.bucket_sync.match(/files/)) return process.nextTick(callback);
				
				self.storage.get( bucket_path + '/files', function(err, files) {
					if (err) return callback(err);
					bucket_files = files;
					callback();
				} );
			},
			function(callback) {
				// load bucket data if needed
				if (!action.bucket_sync.match(/data/)) return process.nextTick(callback);
				
				self.storage.get( bucket_path + '/data', function(err, data) {
					if (err) return callback(err);
					bucket_data = data;
					callback();
				} );
			},
			function(callback) {
				// shallow-merge data and save, if enabled
				if (!bucket_data) return process.nextTick(callback);
				
				// merge into bucket
				Tools.mergeHashInto( bucket_data, info.data || {} );
				action.details += "- Writing updated data to bucket.\n";
				
				// write data back to storage
				self.storage.put( bucket_path + '/data', bucket_data, callback );
			},
			function(callback) {
				// copy files if needed
				if (!bucket_files) return process.nextTick(callback);
				
				var storage_key_prefix = 'files/bucket/' + bucket.id;
				
				action.details += "- Including job files with glob pattern: `" + (action.bucket_glob || '*') + "`\n";
				
				if (!info.files || !info.files.length) {
					action.details += "- No job files found.\n";
					return callback();
				}
				
				// apply glob pattern
				matched_files = info.files.filter( function(file) { return Path.matchesGlob(file.filename, action.bucket_glob || '*'); } );
				if (!matched_files.length) {
					action.details += "- No job files matched glob.\n";
					return callback();
				}
				action.details += `- ${Tools.commify(matched_files.length)} job ${Tools.pluralize('file', matched_files.length)} matched glob.\n`;
				
				// file size limit
				var largest_file_size = Math.max.apply( Math, matched_files.map( function(file) { return file.size; } ) );
				if (largest_file_size > self.config.getPath('client.bucket_upload_settings.max_file_size')) {
					return callback( new Error("One or more of the matched files exceed the maximum allowed bucket file size.") );
				}
				action.details += "- All files are within bucket size limit.\n";
				
				// file count limit
				var num_new_files = 0;
				matched_files.forEach( function(file) {
					if (!Tools.findObject( bucket_files, { filename: file.filename } )) num_new_files++;
				} );
				
				if (bucket_files.length + num_new_files > self.config.getPath('client.bucket_upload_settings.max_files_per_bucket')) {
					return callback( new Error("The operation would exceed the maximum number of allowed files per bucket.") );
				}
				action.details += "- Bucket file count is within limit.\n";
				
				async.eachSeries( matched_files,
					function(file, callback) {
						// add or replace to bucket file list
						var stub = Tools.findObject( bucket_files, { filename: file.filename } );
						
						if (stub) {
							// replace existing file
							stub.filename = file.filename; // NOTE: This MAY be different, due to storage key normalization
							stub.date = Tools.timeNow(true);
							stub.size = file.size;
							stub.job = job.id;
							stub.server = job.server;
							delete stub.username;
							
							action.details += "- Replacing file in bucket: **" + file.filename + "**\n";
							self.logDebug(7, "Replacing file in bucket: " + bucket.id, stub);
						}
						else {
							// add new file
							stub = {
								id: Tools.generateShortID('f'),
								date: Tools.timeNow(true),
								filename: file.filename, 
								path: storage_key_prefix + '/' + Tools.generateUniqueBase64(32) + '/' + Path.basename(file.path), 
								size: file.size,
								job: job.id,
								server: job.server
							};
							bucket_files.push(stub);
							
							action.details += "- Adding new file to bucket: **" + file.filename + "**\n";
							self.logDebug(7, "Adding new file to bucket: " + bucket.id, stub);
						}
						
						// perform the copy (from job space to bucket space)
						self.storage.copy( file.path, stub.path, callback );
					},
					callback
				); // eachSeries
			},
			function(callback) {
				// write file list back to storage, if we changed it
				if (!matched_files) return process.nextTick(callback);
				
				action.details += "- Writing updated file list to bucket.\n";
				self.storage.put( bucket_path + '/files', bucket_files, callback );
			}
		],
		function(err) {
			// all done
			self.storage.unlock( bucket_path );
			action.details += "- End of log.\n";
			
			if (err) {
				action.code = 'bucket';
				action.description = "Failed to store in bucket: " + (err.message || err);
			}
			else {
				action.code = 0;
				action.description = "Successfully stored " + what + " in bucket.";
			}
			callback();
		});
	}
	
	runJobAction_fetch(job, action, callback) {
		// fetch job data and/or files from bucket
		var self = this;
		var info = this.jobDetails[job.id];
		if (!callback) callback = noop;
		
		var bucket = Tools.findObject( this.buckets, { id: action.bucket_id } );
		if (!bucket) {
			action.code = 'bucket';
			action.description = "Bucket not found: " + action.bucket_id;
			return callback();
		}
		
		var what = action.bucket_sync.replace(/_/g, ' ');
		this.appendMetaLog(job, `Fetching ${what} from bucket: ${bucket.title} (#${bucket.id})`);
		
		var bucket_path = 'buckets/' + bucket.id;
		
		action.details = "";
		action.details += "### Fetch Bucket Details:\n\n";
		action.details += "- **Bucket Title:** " + bucket.title + "\n";
		action.details += "- **Bucket ID:** `" + bucket.id + "`\n";
		action.details += "- **Fetch:** " + what + "\n";
		
		action.details += "\n";
		action.details += "### Action Log:\n\n";
		
		// prep job input structure
		if (!info.input) info.input = {};
		if (!info.input.data) info.input.data = {};
		if (!info.input.files) info.input.files = [];
		
		async.series([
			function(callback) {
				// lock bucket in shared mode
				self.storage.shareLock( bucket_path, true, callback );
			},
			function(callback) {
				// load bucket files if needed
				if (!action.bucket_sync.match(/files/)) return process.nextTick(callback);
				
				self.storage.get( bucket_path + '/files', function(err, bucket_files) {
					if (err) return callback(err);
					
					// match files against glob
					action.details += "- Including bucket files with glob pattern: `" + (action.bucket_glob || '*') + "`\n";
					
					if (!bucket_files || !bucket_files.length) {
						action.details += "- No bucket files found.\n";
						return callback();
					}
					
					// apply glob pattern to bucket files
					var matched_files = bucket_files.filter( function(file) { return Path.matchesGlob(file.filename, action.bucket_glob || '*'); } );
					if (!matched_files.length) {
						action.details += "- No bucket files matched glob.\n";
						return callback();
					}
					action.details += `- ${Tools.commify(matched_files.length)} bucket ${Tools.pluralize('file', matched_files.length)} matched glob.\n`;
					
					matched_files.forEach( function(file) {
						var idx = Tools.findObjectIdx( info.input.files, { path: file.path } );
						if (idx > -1) {
							// replace file ref already in input
							action.details += "- Replacing file already in job: **" + file.filename + "**\n";
							info.input.files[idx] = { ...file, bucket: bucket.id };
						}
						else {
							// add new file to input
							action.details += "- Adding new file to job: **" + file.filename + "**\n";
							info.input.files.push({ ...file, bucket: bucket.id });
						}
					} ); // foreach matched file
					
					callback();
				} );
			},
			function(callback) {
				// load bucket data if needed
				if (!action.bucket_sync.match(/data/)) return process.nextTick(callback);
				
				self.storage.get( bucket_path + '/data', function(err, bucket_data) {
					if (err) return callback(err);
					
					if (Array.isArray(bucket_data)) info.input.data.items = bucket_data;
					else Tools.mergeHashInto(info.input.data, bucket_data);
					
					action.details += "- Fetched bucket data and merged with job input.\n";
					callback();
				} );
			}
		],
		function(err) {
			// all done
			self.storage.shareUnlock( bucket_path );
			action.details += "- End of log.\n";
			
			if (err) {
				action.code = 'bucket';
				action.description = "Failed to fetch from bucket: " + (err.message || err);
			}
			else {
				action.code = 0;
				action.description = "Successfully fetched " + what + " from bucket.";
			}
			callback();
		});
	}
	
	runJobAction_ticket(job, action, callback) {
		// create ticket for job action
		// action: { ticket_type, ticket_assignees, ticket_tags }
		var self = this;
		if (!callback) callback = noop;
		
		this.logAction(6, "Creating ticket for job action: " + action.condition, action);
		
		var ticket_template = this.config.getPath('client.new_ticket_template') || {};
		
		var ticket = {
			subject: '', // auto-generated via template
			template: 'job', // generate ticket body from template
			job: job.id,
			type: action.ticket_type,
			status: 'open',
			category: job.category || '',
			assignees: action.ticket_assignees,
			cc: ticket_template.cc || [],
			notify: ticket_template.notify || [],
			events: [],
			tags: action.ticket_tags,
			due: action.ticket_due || ticket_template.due || '',
			server: job.server || ''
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
		
		// generate body (and subject)
		this.generateTicketBody_job(ticket, function(err) {
			if (err) {
				action.code = 'ticket';
				action.description = "Could not generate ticket body: " + err;
				return callback();
			}
			
			// insert ticket to db
			self.unbase.insert( { index: 'tickets', id: ticket.id, data: ticket, fast: true }, function(err) {
				// record is partially indexed
				if (err) {
					action.code = 'ticket';
					action.description = "Could not insert ticket: " + err;
					return callback();
				}
				
				action.code = 0;
				action.description = "Successfully created ticket: #" + ticket.num + ' (' + ticket.id + ')';
				action.loc = '#' + ticket.num;
				
				self.logAction(6, "Successfully created ticket: " + ticket.id, ticket);
				self.logTransaction('ticket_create', ticket.id, { 
					username: 'system',
					ticket: Tools.copyHashRemoveKeys(ticket, { changes: 1 }), 
					keywords: [ ticket.id ] 
				});
				
				// advance ticket number counter
				self.putState('next_ticket_num', ticket.num + 1);
				
				// scan for user triggers (search alerts)
				if (ticket.status != 'draft') self.processTicketChange(ticket.id, ticket.changes);
				
				// update job with new ticket id
				if (!job.tickets) job.tickets = [];
				job.tickets.push( ticket.id );
				
				callback();
			} ); // unbase.insert
		}); // generateTicketBody_alert
	}
	
	runJobAction_plugin(job, action, callback) {
		// run custom plugin for the action
		var self = this;
		var plugin_dir = Path.join( this.config.get('temp_dir'), 'plugins' );
		if (!callback) callback = noop;
		
		var plugin = Tools.findObject( this.plugins, { id: action.plugin_id, type: 'action' } );
		if (!plugin) {
			action.code = 'plugin';
			action.description = "Plugin not found: " + action.plugin_id;
			return callback();
		}
		if (!plugin.enabled) {
			action.code = 'plugin';
			action.description = "Plugin is disabled: " + action.plugin_id;
			return callback();
		}
		
		// fill in missing param defaults
		this.applyPluginParamDefaults(action, plugin);
		
		var hook_args = this.getJobHookData(job, action);
		hook_args.xy = 1; // wire protocol version
		hook_args.type = 'action'; // wire action
		hook_args.condition = action.condition;
		hook_args.params = action.params;
		delete hook_args.env; // child process gets this for free
		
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
				action.description = "Could not determine user information for: " + puid;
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
				action.description = "Could not determine group information for: " + pgid;
				return callback();
			}
		}
		
		this.appendMetaLog(job, "Running custom action Plugin: #" + plugin.id);
		this.logAction(9, "Firing action Plugin for " + action.condition + ": " + plugin.id + ": " + child_cmd);
		
		var child = cp.exec( child_cmd, child_opts, function(err, stdout, stderr) {
			// parse json from output
			var json = null;
			if (!err && stdout.match(/\S/)) {
				// parse last line only, to omit any noise from plugin
				try { json = Tools.sjson.parse( stdout.replace(/\r\n/g, "\n").trim().split(/\n/).pop() ); }
				catch (e) {
					err = new Error("JSON Parse Error: " + (e.message || e));
					err.code = 'json';
				}
			}
			
			action.details = "";
			action.details += "### Plugin Details:\n\n";
			action.details += "- **Plugin ID:** `" + plugin.id + "`\n";
			action.details += "- **Plugin Title:** " + plugin.title + "\n";
			// action.details += "- **Command:** `" + child_cmd + "`\n";
			action.details += "- **Result:** " + (err ? "Error" : "Success") + "\n";
			
			if (err) {
				self.logAction(9, "Action Plugin Error: " + child_cmd + ": " + err);
				action.code = 'plugin';
				action.description = ("" + err).replace(/\r?\n[\s\S]*$/, '');
				action.details += "- **Exit Code:** " + (err.code || 'n/a') + "\n";
				action.details += "- **Signal:** " + (err.signal || 'n/a') + "\n";
			}
			else {
				self.logAction(9, "Action Plugin Completed", { child_cmd, stdout, stderr } );
				action.code = 0;
				action.description = "Successfully ran Action Plugin";
			}
			
			if (json && json.xy) {
				if (json.code) action.code = json.code;
				if (json.description) action.description = '' + json.description;
				if (json.details) action.details += "\n" + json.details.toString().trim() + "\n";
				
				// allow plugin to merge data into job
				if (json.data && Tools.isaHash(json.data) && self.jobDetails[job.id]) {
					var info = self.jobDetails[ job.id ];
					if (action.condition == 'start') {
						if (!info.input) info.input = {};
						if (!info.input.data) info.input.data = {};
						Tools.mergeHashInto( info.input.data, json.data );
					}
					else {
						if (!info.data) info.data = {};
						Tools.mergeHashInto( info.data, json.data );
					}
				}
			}
			else if (stdout.match(/\S/)) {
				action.details += "\n### Plugin Output:\n\n```text\n" + (stdout.trim() || "(Empty)") + "\n```\n";
			}
			
			if (stderr.match(/\S/)) {
				action.details += "\n### Plugin STDERR:\n\n```text\n" + (stderr.trim() || "(Empty)") + "\n```\n";
			}
			
			callback();
		} ); // cp.exec
		
		// Write hook data to child's stdin
		child.stdin.on('error', noop);
		child.stdin.write( JSON.stringify(hook_args) + "\n" );
		child.stdin.end();
	}
	
	getJobHookData(job, action) {
		// return a copy of job object, augmented with all data used in hooks
		var base_app_url = this.config.get('base_app_url');
		
		// if job is in progress, use jobDetails, otherwise job object should have everything
		var info = this.jobDetails[job.id] || job;
		
		var hook_data = {
			env: this.cleanEnv(),
			job: { ...job, ...info },
			action: action,
			event: Tools.findObject( this.events, { id: job.event } ) || null,
			plugin: Tools.findObject( this.plugins, { id: job.plugin } ) || null,
			category: Tools.findObject(this.categories, { id: job.category }) || null,
			nice_server: this.hostID
		};
		
		if (job.server && this.servers[job.server]) {
			var server = hook_data.server = this.servers[job.server];
			
			hook_data.nice_hostname = server.hostname;
			if (this.config.get('hostname_display_strip')) {
				hook_data.nice_hostname = hook_data.nice_hostname.replace( new RegExp(this.config.get('hostname_display_strip')), '' );
			}
			hook_data.nice_server = hook_data.nice_hostname;
			if (server.title) hook_data.nice_server = server.title + ' (' + hook_data.nice_hostname + ')';
		}
		
		var dl_api_name = (job.type == 'workflow') ? 'download_workflow_job_logs' : 'download_job_log';
		
		hook_data.links = {
			job_details: base_app_url + '/#Job?id=' + job.id,
			job_log: base_app_url + '/api/app/' + dl_api_name + '?id=' + job.id + '&t=' + Tools.digestBase64( 'download' + job.id + this.config.get('secret_key'), 'sha256', 16 ),
			job_files: '(None)'
		};
		
		if (info.files && info.files.length) {
			hook_data.links.job_files = info.files.map( function(file) { return `- ${base_app_url}/${file.path}`; } ).join("\n");
		}
		
		hook_data.display = {
			elapsed: Tools.getTextFromSeconds(job.elapsed || 0, false, false),
			log_size: Tools.getTextFromBytes( job.log_file_size || 0 ),
			perf: job.perf || '(No metrics provided)'
		};
		
		// perf may be an object
		if (Tools.isaHash(hook_data.display.perf)) {
			hook_data.display.perf = JSON.stringify(hook_data.display.perf);
		}
		hook_data.display.perf = this.sanitizeMarkdown(hook_data.display.perf);
		
		// compose nice mem/cpu usage info
		hook_data.display.mem = '(Unknown)';
		if (job.mem && job.mem.count) {
			var mem_avg = Math.floor( job.mem.total / job.mem.count );
			hook_data.display.mem = Tools.getTextFromBytes( mem_avg );
			hook_data.display.mem += ' (Peak: ' + Tools.getTextFromBytes( job.mem.max ) + ')';
		}
		hook_data.display.cpu = '(Unknown)';
		if (job.cpu && job.cpu.count) {
			var cpu_avg = Tools.shortFloat( job.cpu.total / job.cpu.count );
			hook_data.display.cpu = '' + cpu_avg + '%';
			hook_data.display.cpu += ' (Peak: ' + Tools.shortFloat( job.cpu.max ) + '%)';
		}
		
		// generate short description for text property
		var text_templates = this.config.get('hook_text_templates');
		var text_template = '';
		
		if (!text_template && action.template) text_template = text_templates[ action.template ];
		if (!text_template) text_template = text_templates[ 'job_' + action.condition ];
		if (!text_template && !job.completed) text_template = text_templates.job_progress;
		if (!text_template && job.code) text_template = text_templates.job_error;
		if (!text_template && !job.code) text_template = text_templates.job_success;
		hook_data.text = this.config.getPath('client.name') + ' ' + this.messageSub( text_template, hook_data, 'n/a' );
		
		return hook_data;
	}
	
	fireSystemHook(action, orig_data) {
		// fire system-level hook for any action, async in background, no callback
		// job actions should be prefixed with job_ (e.g. job_complete)
		// other actions are from API calls (e.g. update_event)
		// logActivity() also calls this
		var self = this;
		var sys_hooks = this.config.get('hooks') || {};
		var hook = sys_hooks[action] || sys_hooks['*'];
		
		if (hook) {
			if ((typeof(hook) == 'string') && hook.match(/^\w+\:\/\/\S+$/)) hook = { url: hook };
			else if ((typeof(hook) == 'string') && hook.match(/^\w+$/)) hook = { web_hook: hook };
			
			var data = Tools.copyHash(orig_data, true);
			
			// Login activity retains this credential internally for session
			// management, but no outgoing hook or template should receive it.
			delete data.session_id;
			
			data.action = action;
			data.epoch = Tools.timeNow(true);
			
			// lookup description if we have a template for it
			var desc_template = this.config.getPath('ui.activity_descriptions.' + action);
			if (desc_template) data.description = Tools.sub( desc_template, data );
			
			// compatibility with slack, discord, pushover, and other web hooks
			if (!data.text && data.description) data.text = data.description;
			data.content = data.message = data.text;
			
			if (hook.url) {
				// allow placeholder subs on url (encoded)
				var url = self.messageSub( hook.url, data, "", encodeURIComponent );
				this.logAction(9, "Firing system web hook for " + action + ": " + url);
				
				this.request.json( url, data, {}, function(err, resp, data) {
					// log response
					if (err) self.logAction(5, "System Web Hook Error: " + url + ": " + err);
					else self.logAction(9, "System Web Hook Response: " + url + ": HTTP " + resp.statusCode + " " + resp.statusMessage);
				} );
			} // web hook
			
			if (hook.web_hook) {
				// fire user-defined web hook
				this.logAction(9, "Firing web hook for " + action + ": " + hook.web_hook);
				this.fireWebHook(hook.web_hook, data);
			}
			
			if (hook.shell_exec) {
				// allow placeholder subs on command
				var cmd = hook.shell_exec;
				var child_opts = {
					cwd: os.tmpdir(),
					env: Object.assign( {}, this.cleanEnv(), { XYOPS: this.server.__version } ),
					timeout: 60 * 1000
				};
				
				this.logAction(9, "Firing system shell hook for " + action + ": " + cmd);
				var child = cp.exec( cmd, child_opts, function(err, stdout, stderr) {
					if (err) self.logAction(5, "System Shell Hook Error: " + cmd + ": " + err);
					else self.logAction(9, "System Shell Hook Completed", { cmd, stdout, stderr } );
				} );
				
				// Write hook data to child's stdin
				child.stdin.on('error', noop);
				child.stdin.write( JSON.stringify({ xy: 1, ...data }) + "\n" );
				child.stdin.end();
			} // command hook
			
			// add variables for email/ticket
			data.nice_date_time = (new Date(data.epoch * 1000)).toString();
			data.hostID = this.hostID;
			data.extras = '';
			
			if (data.admin || data.username || data.ips || data.useragent) {
				data.extras += "\n### Client Info\n\n";
				data.extras += '- **Username:** ' + (data.admin || data.username) + "\n";
				data.extras += '- **IP Addresses:** ' + ((data.ips || []).join(', ') || 'n/a') + "\n";
				data.extras += '- **User Agent:** ' + (data.useragent || 'Unknown') + "\n";
			}
			if (data.server || data.hostname) {
				data.extras += "\n### Server Info\n\n";
				data.extras += '- **Server ID:** ' + (data.server || 'n/a') + "\n";
				data.extras += '- **Hostname:** ' + (data.hostname || 'n/a') + "\n";
				data.extras += '- **IP Address:** ' + (data.ip || 'n/a') + "\n";
			}
			if (!data.extras) data.extras = ' '; // prevent n/a from appearing
			
			data.json = JSON.stringify( Tools.copyHashRemoveKeys(data, { details:1, description:1, nice_date_time:1, extras:1, text:1, message:1, content:1 }), null, "\t" );
			
			if (hook.email) {
				// send email for activity
				data.email_to = hook.email;
				
				// HTTP headers belong in the sanitized activity JSON, not the
				// mailer's custom MIME headers.  Keep that API available to send_email.
				var mail_args = Tools.copyHashRemoveKeys(data, { headers: 1 });
				this.sendFancyMail( 'activity', mail_args, function(err, body, log) {
					if (err) self.logAction(5, "System Email Hook Error: " + hook.email + ": " + err, { log });
					else self.logAction(9, "System Email Hook Completed", { log } );
				}); // sendFancyMail
			}
			
			if (hook.ticket) {
				// create ticket for activity
				// hook.ticket: { assignees?, type?, cc? }
				this.loadMailTemplate('activity', function(err, template) {
					if (err) return self.logError('hook', "Failed to load email template: " + err);
					
					var ticket = Object.assign({}, {
						subject: 'Activity Report: ' + data.description,
						type: 'issue',
						status: 'open',
						category: '',
						assignees: [],
						cc: [],
						notify: [],
						events: [],
						tags: [],
						due: ''
					}, hook.ticket);
					
					ticket.id = Tools.generateShortID('t');
					ticket.num = self.getState('next_ticket_num') || 1;
					ticket.created = ticket.modified = Tools.timeNow(true);
					ticket.username = 'system';
					
					// create first change
					ticket.changes = [{
						type: 'change',
						username: 'system',
						date: ticket.created,
						key: 'created'
					}];
					
					// strip html comments out of template, and trim
					template = template.replace(/<[^>]*>/g, '').trim() + "\n";
					
					// compose body
					ticket.body = self.messageSub( template, data, 'n/a', function(value) {
						if ((typeof(value) == 'string') && (value.length == 0)) return 'n/a';
						else return value;
					} );
					
					self.logAction(5, "Creating ticket for system hook", ticket);
					
					// insert ticket to db
					self.unbase.insert( { index: 'tickets', id: ticket.id, data: ticket, fast: true }, function(err) {
						// record is partially indexed
						if (err) {
							self.logError('ticket', "Failed to insert ticket: " + err);
							return;
						}
						
						self.logAction(6, "Successfully created ticket: " + ticket.id, ticket);
						self.logTransaction('ticket_create', ticket.id, { 
							username: 'system',
							ticket: Tools.copyHashRemoveKeys(ticket, { changes: 1 }), 
							keywords: [ ticket.id ] 
						});
						
						// advance ticket number counter
						self.putState('next_ticket_num', ticket.num + 1);
						
						// scan for user triggers (search alerts)
						if (ticket.status != 'draft') self.processTicketChange(ticket.id, ticket.changes);
					} ); // unbase.insert
				}); // loadMailTemplate
			} // ticket
			
		} // hook
	}
	
	fireWebHook(id, data, callback) {
		// send HTTP request to URL for web hook action
		// callback is passed: (err, {resp, data, perf, url, opts, code, description, details} )
		var self = this;
		var hook = null;
		if (!callback) callback = noop;
		if (!data._fallback) data._fallback = 'N/A';
		
		// locate web_hook object
		if (typeof(id) == 'string') {
			hook = Tools.findObject( this.web_hooks, { id: id } );
			if (!hook) {
				return callback( new Error("Web Hook not found: " + id) );
			}
			if (!hook.enabled) {
				return callback( new Error("Web Hook is disabled: " + id) );
			}
			if (hook.max_per_day && (this.getDailyCustomStat(`web_hooks.${id}.invocations`) >= hook.max_per_day)) {
				return callback( new Error(`Web Hook has reached maximum daily limit: ${id} (${hook.max_per_day}/day)`) );
			}
			this.updateDailyCustomStat(`web_hooks.${id}.invocations`, 1);
		}
		else if (typeof(id) == 'object') {
			// optionally pass in an object for the hook (test mode)
			hook = id;
		}
		else return callback( new Error("Internal Error: Web Hook is not an ID nor object.") );
		
		// add secrets to hook data if applicable, but only if pre-created
		if (hook.id && Tools.findObject( this.web_hooks, { id: hook.id } )) {
			data.secrets = this.getSecretsForType('web_hooks', hook.id);
		}
		
		// Expand only macros in the saved hook template (one level deep).
		// Values inserted from job data or custom text must never become new expressions.
		var url = this.messageSub( hook.url, data, data._fallback, null, true );
		
		// custom http options for web hook
		var hook_opts = this.config.get('web_hook_custom_opts') || {};
		
		var opts = Tools.mergeHashes( hook_opts, {
			"method": hook.method,
			"follow": hook.follow ? 32 : false,
			"retries": hook.retries,
			"timeout": hook.timeout * 1000, // TTFB timeout
			"idleTimeout": hook.timeout * 1000, // socket idle timeout
			"headers": {}
		} );
		
		if (hook.headers && !Array.isArray(hook.headers)) {
			// preventing crash re: issue # 238, will remove later
			return callback( new Error("Web Hook has invalid headers: " + id) );
		}
		
		(hook.headers || []).forEach( function(header) {
			opts.headers[ header.name ] = self.messageSub(header.value, data, data._fallback, null, true);
		} );
		if (!hook.method.match(/^(GET|HEAD)$/) && hook.body.trim().length) {
			opts.data = Buffer.from( self.messageSub(hook.body, data, data._fallback, null, true) );
		}
		if (hook.ssl_cert_bypass) {
			opts.rejectUnauthorized = false;
		}
		
		// allow custom client cert and ca
		if (data.secrets?.XY_TLS_CERT) opts.cert = data.secrets.XY_TLS_CERT;
		if (data.secrets?.XY_TLS_KEY) opts.key = data.secrets.XY_TLS_KEY;
		if (data.secrets?.XY_TLS_CA) opts.ca = data.secrets.XY_TLS_CA;
		if (data.secrets?.XY_TLS_PFX) opts.pfx = Buffer.from(data.secrets.XY_TLS_PFX, 'base64');
		if (data.secrets?.XY_TLS_PASSPHRASE) opts.passphrase = data.secrets.XY_TLS_PASSPHRASE;
		
		// validate client TLS material now, so malformed secrets fail the hook instead of throwing from https.request
		if (opts.cert || opts.key || opts.ca || opts.pfx) {
			try { tls.createSecureContext({ cert: opts.cert, key: opts.key, ca: opts.ca, pfx: opts.pfx, passphrase: opts.passphrase }); }
			catch (err) { return callback(err); }
		}
		
		// try to scrub secrets from output details (best effort)
		var scrubSecrets = null;
		if (data.secrets && Tools.firstKey(data.secrets)) {
			var sec_re = new RegExp( "(" + 
				Object.values(data.secrets).map( sec => Tools.escapeRegExp(sec) ).join('|') + '|' + 
				Object.values(data.secrets).map( sec => Tools.escapeRegExp( encodeURIComponent(sec) ) ).join('|') + 
				")", 'g' );
			scrubSecrets = function(value) { return String(value).replace( sec_re, '(REDACTED)' ); }
		}
		else {
			scrubSecrets = function(value) { return value; };
		}
		
		this.logAction(9, "Sending web hook request: " + url);
		
		this.request.request( url, opts, function(err, resp, data, perf) {
			var code = 0;
			var description = "";
			var details = "";
			
			if (err) {
				code = 'webhook';
				description = "" + scrubSecrets(err);
			}
			else {
				code = 0;
				description = "Success (HTTP " + resp.statusCode + " " + resp.statusMessage + ")";
			}
			
			details = "";
			details += "- **Method:** " + hook.method + "\n";
			details += "- **URL:** " + scrubSecrets(url) + "\n";
			details += "- **Redirects:** " + (hook.follow ? 'Follow' : 'n/a') + "\n";
			details += "- **Max Retries:** " + (hook.retries || 'None') + "\n";
			details += "- **Timeout:** " + Tools.getTextFromSeconds(hook.timeout, false, false) + "\n";
			
			if (Tools.numKeys(opts.headers)) {
				details += "\n**Request Headers:**\n\n```http\n";
				for (var key in opts.headers) {
					details += key + ": " + scrubSecrets(opts.headers[key]) + "\n";
				}
				details += "```\n";
			}
			
			if (opts.data && opts.data.length) {
				details += "\n**Request Body:**\n\n```\n";
				details += scrubSecrets(opts.data.toString().trim()) + "\n```\n";
			}
			
			if (resp && resp.rawHeaders) {
				details += "\n**Response:** HTTP " + resp.statusCode + " " + resp.statusMessage + "\n";
				details += "\n**Response Headers:**\n\n```http\n";
				
				for (var idx = 0, len = resp.rawHeaders.length; idx < len; idx += 2) {
					details += resp.rawHeaders[idx] + ": " + scrubSecrets(resp.rawHeaders[idx + 1]) + "\n";
				}
				details += "```\n";
				
				if (data && data.length) {
					details += "\n**Response Body:**\n\n```\n";
					details += scrubSecrets(data.toString().trim()) + "\n```\n";
				}
				
				if (perf) details += "\n**Performance Metrics:**\n\n```json\n" + JSON.stringify(perf.metrics(), null, "\t") + "\n```\n";
			}
			else if (err) {
				details += "\n**Error:** " + scrubSecrets(err) + "\n";
			}
			
			callback(err, { resp, data, perf, url, opts, code, description, details });
		} );
	}
	
}; // class Actions

module.exports = Actions;
