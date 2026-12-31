// xyOps Workflow Layer
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const jexl = require('jexl');
const Tools = require("pixl-tools");
const noop = function() {};

class Workflows {
	
	logWorkflow(job, node_id, msg, data) {
		// log debug msg with pseudo-component, and append to job log
		var level = 6;
		if (!data) data = {};
		data.job = job.id;
		if (node_id) data.node = node_id;
		
		if (job.state != 'complete') {
			this.appendMetaLog( job, msg, { node: node_id || '' } );
		}
		
		if (this.debugLevel(level)) {
			this.logger.set( 'component', 'Workflow' );
			this.logger.print({ category: 'debug', code: level, msg: msg, data: data });
		}
	}
	
	startWorkflow(job) {
		// start workflow main job
		var self = this;
		var workflow = job.workflow;
		
		workflow.state = {};
		workflow.jobs = {};
		
		// store sub-job output in details, so it isn't synced to clients every second
		var details = this.jobDetails[job.id];
		details.wfJobData = {};
		if (!details.workflowData) details.workflowData = {}; // may be passed in
		
		// sanity checks
		if (!workflow.start) return this.abortJob(job, this.getErrorMessage('workflow.start_required'));
		if (!workflow.nodes || !workflow.nodes.length) return this.abortJob(job, this.getErrorMessage('workflow.runtime_nodes_required'));
		if (!workflow.connections) return this.abortJob(job, this.getErrorMessage('workflow.runtime_connections_required'));
		
		this.logWorkflow(job, null, this.getJobMetaMessage('workflow.starting'));
		
		// workflow itself may have actual targets specified (i.e. set from a parent workflow)
		// allow wf targets to override all node targets, but _xy_override_targets will still prevail if set
		if (job.targets && job.targets.length) {
			this.logWorkflow(job, null, this.getJobMetaMessage('workflow.targets_overridden', {
				targets: job.targets.map( target => '#' + target ).join(', ')
			}));
			workflow.nodes.forEach( function(node) {
				if ((node.type == 'event') || (node.type == 'job')) {
					node.data.targets = Tools.copyHash( job.targets, true );
				}
			} );
		}
		
		var node = Tools.findObject( workflow.nodes, { id: workflow.start } );
		if (!node) return this.abortJob(job, this.getErrorMessage('workflow.start_not_found', { node: workflow.start }));
		
		this.logWorkflow(job, workflow.start, this.getJobMetaMessage('workflow.start_node', {
			type: node.type,
			id: workflow.start
		}));
		
		var data = (details.input && details.input.data) ? details.input.data : {};
		var files = (details.input && details.input.files) ? details.input.files : [];
		
		this.runWorkflowNode({
			job: job,
			node: node,
			overrides: {
				input: {
					data: data,
					files: files
				}
			}
		});
	}
	
	runWorkflowNode(opts) {
		// run single workflow node (id or object)
		// opts: { job, node, overrides?, source? }
		var self = this;
		var { job, node } = opts;
		var workflow = job.workflow;
		if (job.complete || job.workflow.aborted) return; // sanity
		
		if (typeof(node) == 'string') {
			node = opts.node = Tools.findObject( workflow.nodes, { id: node } ) || {};
		}
		
		var func = 'runWFNode_' + node.type;
		if (!this[func]) return this.abortJob(job, this.getErrorMessage('workflow_node.type_unknown', { type: String(node.type) }));
		
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.node_running', node));
		
		// setup node state if not already set (for e.g. join is multi-input)
		if (!workflow.state[ node.id ]) {
			workflow.state[ node.id ] = { started: Tools.timeNow() };
		}
		
		this[func](opts);
	}
	
	/* {
		"id": "nsgbudi7",
		"type": "trigger",
		"x": 53.5,
		"y": 306.4453125
	}, */
	
	runWFNode_trigger(opts) {
		// run trigger node
		var self = this;
		var { job, node } = opts;
		var workflow = job.workflow;
		var state = workflow.state[ node.id ];
		
		// find our event definition
		var event = Tools.findObject( this.events, { id: job.event } );
		if (!event) {
			// should never happen
			return this.abortJob(job, this.getErrorMessage('workflow.linked_event_not_found', { id: String(job.event) }));
		}
		
		// find connected trigger in event timing table
		var trigger = Tools.findObject( event.triggers, { id: node.id } );
		if (!trigger) {
			// should never happen
			return this.abortJob(job, this.getErrorMessage('workflow.linked_trigger_not_found', { id: node.id }));
		}
		
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.trigger_launching', trigger));
		
		// run all connected nodes
		var num_conns = 0;
		Tools.findObjects( workflow.connections, { source: node.id } ).forEach( function(conn) {
			self.runWorkflowNode({ ...opts, node: conn.dest, source: node });
			num_conns++;
		} );
		
		if (!num_conns) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.trigger_output_missing'));
			state.error = true;
		}
		state.completed = Tools.timeNow();
		
		// if this was a scheduled trigger, also light up all trigger option nodes (cosmetic)
		if (trigger.type.match(/^(schedule|single|interval)$/)) {
			event.triggers.filter( function(item) { return !!item.type.match(/^(catchup|nth|range|blackout|delay|precision|quiet|plugin)$/); } ).forEach( function(item) {
				if (!item.enabled) return;
				if (!workflow.state[item.id]) workflow.state[item.id] = {};
				workflow.state[item.id].completed = Tools.timeNow();
			} );
		}
	}
	
	/* {
		"id": "nbiq3bju",
		"type": "event",
		"data": {
			"event": "emcr7qj6x6p",
			"params": {},
			"targets": [],
			"algo": "",
			"tags": []
		},
		"x": 130,
		"y": 481.4453125
	} */

	runWFNode_event(opts) {
		// run event node
		var self = this;
		var { job, node, source } = opts;
		var workflow = job.workflow;
		var state = job.workflow.state[ node.id ];
		var details = this.jobDetails[job.id];
		
		// create space to hold completed job info
		if (!workflow.jobs[ node.id ]) workflow.jobs[ node.id ] = [];
		
		var event = Tools.findObject( this.events, { id: node.data.event } );
		if (!event) {
			// should never happen
			return this.abortJob(job, this.getErrorMessage('workflow_node.linked_event_not_found', { id: String(node.data.event), node: node.id }));
		}
		
		// if we're launching a sub-workflow, it MUST have a manual trigger (so we know what node to start on)
		var trigger = Tools.findObject( event.triggers, { type: 'manual', enabled: true } );
		if (!trigger && event.workflow) {
			return this.abortJob(job, this.getErrorMessage('workflow.manual_run_disabled', { event: String(event.title) }));
		}
		
		// enforce max jobs per workflow run
		var max_jobs = this.config.get('max_jobs_per_workflow') || 1000;
		if (this.countTotalWFJobs(job) >= max_jobs) {
			return this.abortJob(job, this.getErrorMessage('workflow.job_limit_reached', { limit: max_jobs }));
		}
		
		// if node is set to replay, do that now
		if (node.data.replay) {
			return this.replayWorkflowJob(opts);
		}
		
		// create new job object
		var new_job = this.copyEventForJob(event);
		delete new_job.id;
		new_job.event = node.data.event;
		new_job.params = Tools.copyHash( Tools.mergeHashes(event.params || {}, node.data.params || {}), true );
		new_job.source = 'workflow';
		
		// create or merge into job.workflow (so a workflow can launch a sub-workflow)
		if (!new_job.workflow) new_job.workflow = {};
		new_job.workflow.event = job.event;
		new_job.workflow.job = job.id;
		new_job.workflow.node = node.id;
		new_job.workflow.launcher = source ? source.id : null;
		new_job.workflow.params = job.params || {};
		new_job.workflow.now = job.now;
		
		// set start node for sub-workflows
		if (event.workflow && !new_job.workflow.start) new_job.workflow.start = trigger.id;
		
		// allow node to override certain bits
		if (node.data.label) new_job.plabel = node.data.label;
		if (node.data.targets && node.data.targets.length) new_job.targets = Tools.copyHash(node.data.targets, true);
		if (node.data.expression) new_job.expression = node.data.expression;
		if (node.data.algo) new_job.algo = node.data.algo;
		if (node.data.tags && node.data.tags.length) new_job.tags = Tools.copyHash(node.data.tags, true);
		
		// finally, allow runtime to override (i.e. from controller or launch)
		if (opts.overrides) {
			Tools.mergeHashInto( new_job, Tools.copyHash( opts.overrides, true ) );
		}
		
		// copy over special flags if the parent workflow job has them
		if (job.test) {
			new_job.test = true;
			['test_actions', 'test_limits', 'test_conditions'].forEach( function(key) {
				if (key in job) new_job[key] = job[key];
			} );
		}
		if (job.invisible) new_job.invisible = true;
		if (job.ephemeral) new_job.ephemeral = true;
		
		// blend actions and limits
		if (!new_job.actions) new_job.actions = [];
		if (!new_job.limits) new_job.limits = [];
		
		// copy over workflow data so job can share it
		new_job.workflowData = details.workflowData;
		
		// copy over magic metadata if present
		if (details.magic) new_job.magic = details.magic;
		
		// pass workflow-level _xy_override_ params into sub-job props
		if (job.params) {
			for (var key in job.params) {
				if (key.match(/^_xy_override_(\w+)$/) && job.params[key] && job.params[key].length) {
					var sub_key = RegExp.$1;
					if (self.isReservedJobOverrideKey(key)) {
						self.logWorkflow(job, node.id, self.getJobMetaMessage('workflow.override_param_reserved', { key }));
						continue;
					}
					new_job[sub_key] = job.params[key];
				}
			} // foreach param
		} // job.params
		
		Tools.findObjects( workflow.connections, { source: node.id } ).forEach( function(conn) {
			var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
			if (dest.type == 'limit') {
				new_job.limits.push( Tools.copyHash( Tools.mergeHashes(dest.data, { source: 'workflow' }), true) );
			}
			else if ((dest.type == 'action') && conn.condition) {
				// all action connections should have a condition
				new_job.actions.push( Tools.copyHash( Tools.mergeHashes(dest.data, { id: conn.dest, condition: conn.condition, conn: conn.id, source: 'workflow' }), true ) );
			}
		});
		
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.event_running', event), { job: new_job });
		
		this.launchJob(new_job, function(err, id) {
			if (err) return self.abortJob(job, self.getErrorMessage('job.launch_failed', { error: String(err.message || err) }));
			self.logWorkflow(job, node.id, self.getJobMetaMessage('workflow.event_job_launched', { id: String(id) }));
		});
	}
	
	/* {
		"id": "n3duezg7",
		"type": "job",
		"data": {
			"params": {
				"script": "#!/bin/sh\n\n# Enter your shell script code here\necho \"Drained.\"\n",
				"annotate": true,
				"json": false
			},
			"targets": [
				"main"
			],
			"algo": "random",
			"tags": [],
			"label": "Drain Pond",
			"category": "general",
			"plugin": "shellplug",
			"icon": ""
		},
		"x": 505,
		"y": 165
	}, */
	
	runWFNode_job(opts) {
		// run ad-hoc job (plugin) node
		var self = this;
		var { job, node, source } = opts;
		var workflow = job.workflow;
		var state = job.workflow.state[ node.id ];
		var details = this.jobDetails[job.id];
		
		// create space to hold completed job info
		if (!workflow.jobs[ node.id ]) workflow.jobs[ node.id ] = [];
		
		// enforce max jobs per workflow run
		var max_jobs = this.config.get('max_jobs_per_workflow') || 1000;
		if (this.countTotalWFJobs(job) >= max_jobs) {
			return this.abortJob(job, this.getErrorMessage('workflow.job_limit_reached', { limit: max_jobs }));
		}
		
		// if node is set to replay, do that now
		if (node.data.replay) {
			return this.replayWorkflowJob(opts);
		}
		
		// create new job object
		var new_job = Tools.copyHash( node.data, true );
		
		// Only node settings may be copied into a new job.
		var allowed_keys = new Set([
			'params', 'targets', 'expression', 'algo', 'tags',
			'label', 'icon', 'category', 'plugin'
		]);
		for (var key of Object.keys(new_job)) {
			if (!allowed_keys.has(key)) delete new_job[key];
		}
		
		new_job.event = job.event;
		new_job.source = 'workflow';
		new_job.workflow = {
			event: job.event,
			job: job.id,
			node: node.id,
			launcher: source ? source.id : null,
			params: job.params || {},
			now: job.now
		};
		
		if (new_job.label) { new_job.plabel = new_job.label; delete new_job.label; }
		if (new_job.icon) { new_job.picon = new_job.icon; delete new_job.icon; }
		
		// pass along input, etc. from previous job (or parent job if this is a launch situation)
		if (opts.overrides) {
			Tools.mergeHashInto( new_job, Tools.copyHash( opts.overrides, true ) );
		}
		
		// add type indicating this is an "ad-hoc" job (it has no event per se)
		new_job.type = 'adhoc';
		
		// copy over special flags if the parent workflow job has them
		if (job.test) {
			new_job.test = true;
			['test_actions', 'test_limits', 'test_conditions'].forEach( function(key) {
				if (key in job) new_job[key] = job[key];
			} );
		}
		if (job.invisible) new_job.invisible = true;
		if (job.ephemeral) new_job.ephemeral = true;
		
		// copy over workflow data so job can share it
		new_job.workflowData = details.workflowData;
		
		// copy over magic metadata if present
		if (details.magic) new_job.magic = details.magic;
		
		// pass workflow-level _xy_override_ params into sub-job props
		if (job.params) {
			for (var key in job.params) {
				if (key.match(/^_xy_override_(\w+)$/) && job.params[key] && job.params[key].length) {
					var sub_key = RegExp.$1;
					if (self.isReservedJobOverrideKey(key)) {
						self.logWorkflow(job, node.id, self.getJobMetaMessage('workflow.override_param_reserved', { key }));
						continue;
					}
					new_job[sub_key] = job.params[key];
				}
			} // foreach param
		} // job.params
		
		// add actions and limits
		new_job.actions = [];
		new_job.limits = [];
		
		Tools.findObjects( workflow.connections, { source: node.id } ).forEach( function(conn) {
			var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
			if (dest.type == 'limit') {
				new_job.limits.push( Tools.copyHash( Tools.mergeHashes(dest.data, { source: 'workflow' }), true) );
			}
			else if ((dest.type == 'action') && conn.condition) {
				// all action connections should have a condition
				new_job.actions.push( Tools.copyHash( Tools.mergeHashes(dest.data, { id: conn.dest, condition: conn.condition, conn: conn.id, source: 'workflow' }), true ) );
			}
		});
		
		var plugin = Tools.findObject( this.plugins, { id: new_job.plugin } ) || { title: new_job.plugin };
		
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.custom_job_running', { title: new_job.plabel || plugin.title }), { job: new_job });
		
		this.launchJob(new_job, function(err, id) {
			if (err) return self.abortJob(job, self.getErrorMessage('job.launch_failed', { error: String(err.message || err) }));
			self.logWorkflow(job, node.id, self.getJobMetaMessage('workflow.custom_job_launched', { id: String(id) }));
		});
	}
	
	/* {
		"id": "nt5mj46b",
		"type": "action",
		"data": {
			"enabled": true,
			"type": "web_hook",
			"web_hook": "example_hook"
		},
		"x": 998,
		"y": 197
	}, */
	
	runWFNode_action(opts) {
		// run action node (i.e. wired via complete condition)
		// use outer workflow job as context for action
		var self = this;
		var { job, node, source } = opts;
		var workflow = job.workflow;
		var state = job.workflow.state[ node.id ];
		
		if (!node.data.enabled) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.action_disabled', node.data));
			return;
		}
		if (node.data.type == 'suspend') {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.action_suspend_wiring_invalid'));
			state.error = true;
			return;
		}
		
		// default to the generic "complete" condition if not specified
		if (!opts.condition) opts.condition = 'complete';
		
		// possibly skip due to test conditions
		if (job.test && job.test_conditions && !job.test_conditions.includes(opts.condition)) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.action_test_condition_skipped', {
				type: node.data.type,
				condition: opts.condition
			}));
			return;
		}
		
		state.active = true;
		delete state.completed;
		
		// make a copy of the action, then merge it into our node state
		// (i.e. do not taint the node array with the action results)
		var action = Tools.copyHash(node.data, true);
		action.condition = opts.condition;
		action.overrides = opts.overrides || {};
		
		this.logWorkflow(job, node.id, this.getJobMetaMessage('action_executing', {
			type: action.type,
			condition: action.condition
		}));
		
		self.runJobAction(job, action, function() {
			state.active = false;
			state.completed = Tools.timeNow();
			Tools.mergeHashInto(state, action);
			
			// tick workflow here, in case this was the final action
			self.tickWorkflow(job);
		});
	}
	
	/* {
		"id": "nc12eefd",
		"type": "controller",
		"data": {
			"controller": "multiplex",
			"stagger": 5,
			"continue": 100
		},
		"x": 235,
		"y": 180
	}, */
	
	runWFNode_controller(opts) {
		// run controller node
		var self = this;
		var { job, node, source } = opts;
		var workflow = job.workflow;
		var state = job.workflow.state[ node.id ];
		
		var type = node.data.controller;
		var func = 'runWFController_' + type;
		
		if (!this[func]) {
			// should never happen
			return this.abortJob(job, this.getErrorMessage('workflow_controller.type_unknown', { type: String(type) }));
		}
		this[func](opts);
	}
	
	runWFController_multiplex(opts) {
		// run mutiplex controller
		var self = this;
		var { job, node, source } = opts;
		var workflow = job.workflow;
		var state = job.workflow.state[ node.id ];
		
		// find single node we need to control
		var conns = Tools.findObjects( workflow.connections, { source: node.id } );
		if (!conns.length) {
			// totally could happen
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_output_missing', {
				controller: 'multiplex',
				id: node.id
			}));
			state.error = true;
			return;
		}
		if (conns.length > 1) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_output_multiple', {
				controller: 'multiplex',
				count: conns.length
			}));
			state.error = true;
			return;
		}
		var conn = conns[0];
		
		var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
		if (!dest) {
			// should never happen
			state.error = true;
			return this.abortJob(job, this.getErrorMessage('workflow_node.not_found', { node: '#' + conn.dest }));
		}
		
		if (!dest.type.match(/^(event|job)$/)) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_output_type_invalid', { controller: 'multiplex' }));
			state.error = true;
			return;
		}
		
		// multiplex needs to support both event and job nodes
		var event = null;
		if (dest.data.event) {
			event = Tools.findObject( this.events, { id: dest.data.event } );
			if (!event) {
				// should never happen
				state.error = true;
				return this.abortJob(job, this.getErrorMessage('workflow_node.linked_event_not_found', { id: String(dest.data.event), node: dest.id }));
			}
		}
		
		// pull targets out of node, or use event targets if applicable
		var targets = dest.data.targets || [];
		if (!targets.length && event) targets = event.targets;
		
		if (!targets.length) {
			state.error = true;
			return this.abortJob(job, this.getErrorMessage('workflow_controller.multiplex_targets_missing'));
		}
		
		// pull expression out of node, or use event expression if applicable
		var expression = dest.data.expression || '';
		if (!expression && event) expression = event.expression || '';
		
		// expand targets to list of servers
		var server_ids = [];
		
		// gather all server candidates (targets may be groups and/or servers)
		(targets || []).forEach( function(target) {
			if (self.servers[target]) {
				server_ids.push(target);
				return;
			}
			
			var group = Tools.findObject( self.groups, { id: target } );
			if (!group) return;
			
			Object.values(self.servers).forEach( function(server) {
				if (server.groups.includes(group.id)) server_ids.push( server.id );
			} );
		} );
		
		// filter by actual online servers at the present moment
		server_ids = server_ids.filter( function(server_id) {
			return self.servers[server_id] && self.servers[server_id].enabled;
		} );
		
		// certain alerts being active may remove server from candidates
		server_ids = server_ids.filter( this.filterServerByAlerts.bind(this) );
		
		// apply target expression to further reduce server candidates
		if (expression) try {
			server_ids = server_ids.filter( function(server_id) {
				return !!jexl.evalSync( expression, self.servers[server_id] );
			} );
		}
		catch (err) {
			state.error = true;
			return this.abortJob(job, this.getErrorMessage('workflow_controller.target_expression_failed', { expression, error: String(err) }));
		}
		
		if (!server_ids.length) {
			// totally could happen
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.multiplex_servers_unavailable'));
			return;
		}
		
		// keep track of child jobs
		state.active = true;
		state.max = server_ids.length;
		state.count = 0;
		delete state.completed;
		
		var log_key = (server_ids.length == 1) ? 'workflow.controller_launch_one' : 'workflow.controller_launch_many';
		
		this.logWorkflow(job, node.id, this.getJobMetaMessage(log_key, {
			controller: 'multiplex', 
			count: server_ids.length, 
			id: dest.id
		}));
		
		// launch each job, overriding target, and passing along input, if applicable
		server_ids.forEach( function(server_id, idx) {
			var overrides = opts.overrides ? Tools.copyHash(opts.overrides, true) : {};
			overrides.targets = [ server_id ];
			
			// optionally stagger jobs using start_delay state
			if (node.data.stagger && idx) {
				overrides.state = 'start_delay';
				overrides.until = Tools.timeNow() + (node.data.stagger * idx);
			}
			
			self.runWorkflowNode({
				job: job,
				node: dest,
				source: node,
				overrides: overrides
			});
		} );
	}
	
	runWFController_repeat(opts) {
		// run repeat controller
		var self = this;
		var { job, node, source } = opts;
		var workflow = job.workflow;
		var state = job.workflow.state[ node.id ];
		
		// find single node we need to control
		var conns = Tools.findObjects( workflow.connections, { source: node.id } );
		if (!conns.length) {
			// totally could happen
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_output_missing', {
				controller: 'repeat',
				id: node.id
			}));
			state.error = true;
			return;
		}
		if (conns.length > 1) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_output_multiple', {
				controller: 'repeat',
				count: conns.length
			}));
			state.error = true;
			return;
		}
		var conn = conns[0];
		
		var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
		if (!dest) {
			// should never happen
			state.error = true;
			return this.abortJob(job, this.getErrorMessage('workflow_node.not_found', { node: '#' + conn.dest }));
		}
		
		if (!dest.type.match(/^(event|job)$/)) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_output_type_invalid', { controller: 'repeat' }));
			state.error = true;
			return;
		}
		
		// keep track of child jobs
		state.active = true;
		state.max = node.data.repeat || 1;
		state.count = 0;
		delete state.completed;
		
		var log_key = (state.max == 1) ? 'workflow.controller_launch_one' : 'workflow.controller_launch_many';
		
		this.logWorkflow(job, node.id, this.getJobMetaMessage(log_key, {
			controller: 'repeat', 
			count: state.max, 
			id: dest.id
		}));
		
		// launch all the jobs in "parallel" (they will queue up if configured)
		for (var idx = 0, len = state.max; idx < len; idx++) {
			var overrides = opts.overrides ? Tools.copyHash(opts.overrides, true) : {};
			self.runWorkflowNode({
				job: job,
				node: dest,
				source: node,
				overrides: overrides
			});
		}
	}
	
	runWFController_split(opts) {
		// run split controller
		var self = this;
		var { job, node, source } = opts;
		var workflow = job.workflow;
		var details = this.jobDetails[job.id];
		var state = job.workflow.state[ node.id ];
		
		// split needs an input object to become the "context" of the user path eval
		if (!opts.overrides || !opts.overrides.input) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.split_input_missing'));
			state.error = true;
			return;
		}
		
		var context = opts.context || opts.overrides.input;
		
		// ensure split controller always has access to workflow job object and params
		if (!context.workflow) context.workflow = job;
		if (!context.params) context.params = job.params || {};
		if (!context.workflowData) context.workflowData = details.workflowData;
		
		// evaluate split expression
		var exp = node.data.split;
		var value = false;
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.split_expression_evaluating', { expression: String(exp) }));
		
		try {
			value = jexl.evalSync( exp, context );
		}
		catch (err) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.split_expression_failed', {
				expression: String(exp),
				error: String(err)
			}));
			state.error = true;
			return;
		}
		
		if (!value) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.split_not_array', { expression: String(exp) }));
			state.error = true;
			return;
		}
		
		// allow user to point to a string, which is then trimmed and line-split
		if (typeof(value) == 'string') {
			value = value.trim().split(/\r?\n/);
		}
		
		if (!Array.isArray(value)) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.split_not_array', { expression: String(exp) }));
			state.error = true;
			return;
		}
		
		// allow split controller to filter items
		if (node.data.filter) {
			try {
				value = value.filter( function(item, idx) {
					context.item = item;
					context.index = idx;
					return jexl.evalSync( node.data.filter, context );
				} );
			}
			catch (err) {
				this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.split_filter_failed', {
					expression: node.data.filter,
					error: String(err)
				}));
				state.error = true;
				return;
			}
			delete context.item;
			delete context.index;
		}
		
		// empty splits are only allowed when no successful jobs are required to continue
		if (!value.length && (node.data.continue > 0)) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.split_empty', { expression: String(exp) }));
			state.error = true;
			return;
		}
		
		// optionally chunk the list
		var is_chunked = false;
		if (node.data.chunk && (node.data.chunk > 1)) {
			var chunks = [];
			var chunk = [];
			
			value.forEach( function(item) {
				chunk.push(item);
				if (chunk.length >= node.data.chunk) {
					chunks.push(chunk);
					chunk = [];
				}
			});
			if (chunk.length) chunks.push(chunk);
			
			value = chunks;
			is_chunked = true;
		}
		
		// find single node we need to control
		var conns = Tools.findObjects( workflow.connections, { source: node.id } );
		if (!conns.length) {
			// totally could happen
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_output_missing', {
				controller: 'split',
				id: node.id
			}));
			state.error = true;
			return;
		}
		
		// switch to unmananged mode if split is not wired to a single event or job node
		var goUnmanaged = function() {
			self.logWorkflow(job, node.id, self.getJobMetaMessage('workflow.split_unmanaged', {
				items: value.length,
				destinations: conns.length
			}));
			
			// controller is complete
			state.active = false;
			state.completed = Tools.timeNow();
			
			conns.forEach( function(conn) {
				var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
				if (!dest) {
					// should never happen
					self.logWorkflow(job, node.id, self.getJobMetaMessage('workflow.split_destination_not_found', { id: conn.dest }));
					return;
				}
				
				value.forEach( function(item) {
					var overrides = Tools.copyHash(opts.overrides, true);
					
					if (is_chunked) {
						if (exp == 'files') overrides.input.files = [ ...item ];
						else overrides.input.data = { items: item };
					}
					else {
						if (exp == 'files') overrides.input.files = [ item ];
						else overrides.input.data = { item };
					}
					
					self.runWorkflowNode({
						job: job,
						node: dest,
						source: node,
						overrides: overrides
					});
				}); // foreach split item
			} ); // foreach conn
		}; // unmanaged
		
		if (conns.length > 1) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.split_outputs_multiple', { count: conns.length }));
			goUnmanaged();
			return;
		}
		var conn = conns[0];
		
		var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
		if (!dest) {
			// should never happen
			state.error = true;
			return this.abortJob(job, this.getErrorMessage('workflow_node.not_found', { node: '#' + conn.dest }));
		}
		if (!dest.type.match(/^(event|job)$/)) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.split_output_type_invalid'));
			goUnmanaged();
			return;
		}
		
		if (!value.length) {
			// no items to split, so let continueWFController handle finishing
			state.active = false;
			state.max = 0;
			state.count = 0;
			state.completed = Tools.timeNow();
			this.continueWFController({ job, workflow, node, state, sub_node: dest });
			return;
		}
		
		// keep track of child jobs
		state.active = true;
		state.max = value.length;
		state.count = 0;
		delete state.completed;
		
		var log_key = (state.max == 1) ? 'workflow.controller_launch_one' : 'workflow.controller_launch_many';
		
		this.logWorkflow(job, node.id, this.getJobMetaMessage(log_key, {
			controller: 'split', 
			count: state.max, 
			id: dest.id
		}));
		
		// launch all the jobs in "parallel" (they will queue up if configured)
		value.forEach( function(item) {
			var overrides = Tools.copyHash(opts.overrides, true);
			
			if (is_chunked) {
				if (exp == 'files') overrides.input.files = [ ...item ];
				else overrides.input.data = { items: item };
			}
			else {
				if (exp == 'files') overrides.input.files = [ item ];
				else overrides.input.data = { item };
			}
			
			self.runWorkflowNode({
				job: job,
				node: dest,
				source: node,
				overrides: overrides
			});
		}); // foreach split item
	}
	
	runWFController_join(opts) {
		// run join controller
		var self = this;
		var { job, node, source } = opts;
		var workflow = job.workflow;
		var state = job.workflow.state[ node.id ];
		var details = this.jobDetails[job.id];
		
		if (!state.active) {
			// first connection coming in
			state.max = Tools.findObjects( workflow.connections, { dest: node.id } ).length;
			if (!state.max) {
				// should never happen
				this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.join_input_missing'));
				state.error = true;
				return;
			}
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.join_initializing', { count: state.max }));
			state.count = 0;
			state.active = true;
			delete state.completed;
		} // first
		
		state.count++;
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.join_progress', { count: state.count, total: state.max }));
		if (state.count < state.max) return;
		
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.join_inputs_completed'));
		state.active = false;
		state.completed = Tools.timeNow();
		
		var overrides = {
			input: {
				files: [],
				data: {
					items: [],
					combined: {}
				}
			}
		};
		
		// find all connections into us and join all job data (and files) to pass along
		var num_success = 0;
		Tools.findObjects( workflow.connections, { dest: node.id } ).forEach( function(conn) {
			// var source = Tools.findObject( workflow.nodes, { id: conn.source } );
			var jobs = workflow.jobs[ conn.source ];
			(jobs || []).forEach( function(stub) {
				if (stub.retried) return; // ignore retries when joining data
				if (!stub.code) num_success++;
				if (stub.files && stub.files.length) overrides.input.files = overrides.input.files.concat(stub.files);
				overrides.input.data.items.push( details.wfJobData[stub.id] || {} );
				Tools.mergeHashInto(overrides.input.data.combined, details.wfJobData[stub.id] || {});
			} );
		} );
		
		// measure success across the same jobs collected above, including jobs without output
		var data = overrides.input.data;
		data.percentage = data.items.length ? num_success / data.items.length * 100 : null;
		
		// find single node we need to pass the torch to
		var conns = Tools.findObjects( workflow.connections, { source: node.id } );
		if (!conns.length) {
			// totally could happen
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_output_missing', {
				controller: 'join',
				id: node.id
			}));
			state.error = true;
			return;
		}
		if (conns.length > 1) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_output_multiple', {
				controller: 'join',
				count: conns.length
			}));
			state.error = true;
			return;
		}
		var conn = conns[0];
		
		var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
		if (!dest) {
			// should never happen
			state.error = true;
			return this.abortJob(job, this.getErrorMessage('workflow_node.not_found', { node: '#' + conn.dest }));
		}
		
		self.runWorkflowNode({
			job: job,
			node: dest,
			source: node,
			overrides: overrides
		});
	}
	
	runWFController_decision(opts) {
		// run decision node
		var self = this;
		var { job, node, source } = opts;
		var workflow = job.workflow;
		var details = this.jobDetails[job.id];
		var state = job.workflow.state[ node.id ];
		
		// decision needs an input object to become the "context" of the user eval
		if (!opts.overrides || !opts.overrides.input) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.decision_input_missing'));
			state.error = true;
			return;
		}
		
		var context = Object.assign( {}, opts.context || opts.overrides.input );
		var exp = node.data.decision;
		var value = false;
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.decision_expression_evaluating', { expression: String(exp) }));
		
		// ensure decision controller always has access to workflow job object and params
		if (!context.input) context.input = context; // convenience
		if (!context.workflow) context.workflow = job;
		if (!context.params) context.params = job.params || {};
		if (!context.workflowData) context.workflowData = details.workflowData;
		
		try {
			value = jexl.evalSync( exp, context );
		}
		catch (err) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.decision_expression_failed', {
				expression: String(exp),
				error: String(err)
			}));
			state.error = true;
			return;
		}
		
		if (!value) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.decision_expression_false', { expression: String(exp) }));
			
			if (node.data.abort) {
				this.abortJob(job, this.getErrorMessage('workflow_controller.decision_false', { expression: exp }));
			}
			
			return;
		}
		
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.decision_expression_true', { expression: String(exp) }));
		
		// find all attached wires to controller as outputs
		var conns = Tools.findObjects( workflow.connections, { source: node.id });
		if (!conns.length) {
			// could totally happen
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.decision_output_missing'));
			state.error = true;
			return;
		}
		
		conns.forEach( function(conn) {
			var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
			if (!dest) {
				// should never happen
				self.logWorkflow(job, node.id, self.getJobMetaMessage('workflow.decision_destination_not_found', { id: conn.dest }));
				return;
			}
			self.runWorkflowNode({
				job: job,
				node: dest,
				source: node,
				overrides: opts.overrides
			});
		} );
		
		state.completed = Tools.timeNow();
	}
	
	runWFController_wait(opts) {
		// run wait controller node
		var self = this;
		var { job, node, source } = opts;
		var workflow = job.workflow;
		var state = job.workflow.state[ node.id ];
		var details = this.jobDetails[job.id];
		
		if (state.active) {
			// user wired multiple connections in
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.wait_active'));
			return;
		}
		
		var log_key = (node.data.wait == 1) ? 'workflow.wait_one' : 'workflow.wait_many';
		this.logWorkflow(job, node.id, this.getJobMetaMessage(log_key, { seconds: node.data.wait }));
		this.jobsChanged = true;
		
		if (node.data.wait >= 0) {
			state.active = true;
			state.start = Tools.timeNow();
			delete state.completed;
			
			// stash overrides if given
			if (opts.overrides) {
				details.wfJobData[node.id] = opts.overrides;
			}
		}
	}
	
	replayWorkflowJob(opts) {
		// replay old sub-job and infuse results into workflow
		var self = this;
		var { job, node, source } = opts;
		var state = job.workflow.state[ node.id ];
		
		// for multi-node replays, use node's state to keep track
		// if we exhaust the array, just start it over with another copy (edge case)
		if (!state.replay || !state.replay.length) {
			state.replay = [ ...Tools.alwaysArray( node.data.replay ) ];
		}
		
		// replay may be an array or string
		var job_id = state.replay.shift();
		if (!job_id) return; // sanity
		
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.job_replaying', { id: job_id }));
		
		// make sure workflow doesn't finish while we're loading
		// (race condition with tickWorkflow)
		state.loading = (state.loading || 0) + 1;
		
		this.storage.enqueue( function(task, callback) {
			self.unbase.get( 'jobs', job_id, function(err, sub_job) {
				callback(); // enqueue callback
				if (job.complete) return; // sanity
				state.loading--;
				
				if (err) {
					return self.abortJob(job, self.getErrorMessage('workflow.replay_job_not_found', { id: job_id }));
				}
				
				// clean up job data for replay
				sub_job.replay = true;
				sub_job.source = 'workflow';
				
				if (!sub_job.workflow) sub_job.workflow = {};
				sub_job.workflow.job = job.id;
				sub_job.workflow.node = node.id;
				sub_job.workflow.launcher = source ? source.id : null;
				delete sub_job.workflow.redirect;
				
				self.finishWorkflowJob(sub_job);
			}); // unbase.get
		}); // storage.enqueue
	}
	
	isWorkflowLeafNode(opts) {
		// check if node is a left node, based on connections and sub-job result
		var { job, sub_job, node, workflow } = opts;
		
		// handle legacy bubble mode (i.e. ALL nodes are effectively leaves)
		if (job.bubble !== 'leaf') return true;
		
		if (sub_job.workflow.redirect) {
			// special redirect to custom node (i.e. from suspend/resume action)
			return false;
		}
		
		// compile a list of acceptable wire conditions based on job result
		var conditions = this.getCompletedJobConditions(sub_job);
		
		// always add continue condition, to prevent those nodes from being considered leaves
		// (even if the controller continue percentage is not met)
		conditions.push('continue');
		
		// find nodes connected to us
		var is_leaf = true;
		
		Tools.findObjects( workflow.connections, { source: node.id }).forEach( function(conn) {
			if (!is_leaf) return;
			
			var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
			if (!dest) return; // should never happen
			if (dest.type.match(/^(action|limit)$/)) return; // skip these node types here
			if (!conn.condition || !conditions.includes(conn.condition)) return; // certain conditions apply
			
			// flow continues, so node is not a leaf
			is_leaf = false;
		}); // foreach connection
		
		return is_leaf;
	}
	
	finishWorkflowJob(sub_job) {
		// a workflow sub-job has finished (success or fail)
		var self = this;
		
		// Ordinary jobs have their own source and cannot complete a workflow
		// node, even if a queued job has a stale forged parent pointer.
		if (sub_job.source && (sub_job.source != 'workflow')) return;
		
		// job always refers to the parent workflow job
		var job = this.activeJobs[ sub_job.workflow.job ];
		if (!job) return; // sanity check
		
		var workflow = job.workflow;
		var details = this.jobDetails[job.id];
		
		// find the node for the sub-job that completed
		var node = Tools.findObject( workflow.nodes, { id: sub_job.workflow.node } );
		if (!node) {
			// should never happen
			return this.abortJob(job, this.getErrorMessage('workflow_node.not_found', { node: String(sub_job.workflow.node) }));
		}
		
		// vary log messaging based on result
		if (sub_job.code) {
			if (sub_job.code == 'abort') this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.job_aborted', sub_job));
			else this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.job_failed', sub_job));
		}
		else {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.job_completed', sub_job));
		}
		
		// pass along data and files to wf state, and new nodes launched
		var overrides = {
			parent: {
				job: sub_job.id,
				event: sub_job.event,
				code: sub_job.code,
				description: sub_job.description
			},
			input: {
				data: Tools.copyHash( sub_job.data || {}, true ),
				files: Tools.copyHash( sub_job.files || [], true )
			}
		};
		
		// don't bubble up data or files for retries
		if (sub_job.retried) {
			overrides.input.files = [];
			overrides.input.data = {};
		}
		
		// track completed job in workflow
		var stub = {
			id: sub_job.id,
			code: sub_job.code,
			description: sub_job.description,
			server: sub_job.server || '',
			completed: sub_job.completed,
			elapsed: sub_job.elapsed,
			tags: Tools.copyHash( sub_job.tags || [], true ),
			files: overrides.input.files,
			leaf: this.isWorkflowLeafNode({ job, sub_job, node, workflow })
		};
		if (sub_job.retried) stub.retried = true;
		if (sub_job.label) stub.label = sub_job.label;
		if (sub_job.icon) stub.icon = sub_job.icon;
		if (sub_job.replay) stub.replay = sub_job.replay;
		if (sub_job.ephemeral) stub.deleted = true;
		workflow.jobs[ node.id ].push(stub);
		
		// track data separately in details, to avoid syncing to clients
		details.wfJobData[sub_job.id] = overrides.input.data;
		
		// merge in workflowData from sub job, unless it is already our shared object
		if (sub_job.workflowData !== details.workflowData) {
			this.mergeConcatInto( details.workflowData, sub_job.workflowData || {} );
		}
		
		// if job was retried, return now
		if (sub_job.retried) return;
		
		var ok_bubble_tags = stub.leaf && (!job.opts || !job.opts.includes('isolate_tags'));
		var ok_bubble_content = stub.leaf && (!job.opts || !job.opts.includes('isolate_content'));
		
		// bubble up user tags into top-level workflow job
		if (ok_bubble_tags && sub_job.tags && sub_job.tags.length) {
			if (!job.tags) job.tags = [];
			
			// filter out system tags, only bubble user tags
			job.tags = job.tags.concat( sub_job.tags.filter( function(tag) { return !tag.match(/^_/); } ) );
			
			// dedupe tags array
			job.tags = [...new Set(job.tags)];
		}
		
		// bubble up user content to top-level workflow job
		if (ok_bubble_content && sub_job.table) {
			job.table = sub_job.table;
			job.redraw = Tools.generateShortID();
		}
		if (ok_bubble_content && sub_job.html) {
			job.html = sub_job.html;
			job.redraw = Tools.generateShortID();
		}
		
		// we may need to abort the whole workflow
		if (sub_job.code && job.opts && job.opts.includes('first_abort')) {
			return this.abortJob(job, this.getErrorMessage('workflow.first_job_failed'));
		}
		
		// if top-level job is complete, exit now (don't run any actions or nodes)
		if (job.complete || job.workflow.aborted) return;
		
		// let controller know job finished, if applicable
		if (sub_job.workflow.launcher) {
			var launcher_node = Tools.findObject( workflow.nodes, { id: sub_job.workflow.launcher } );
			if (!launcher_node) {
				// should never happen
				return this.abortJob(job, this.getErrorMessage('workflow_node.source_not_found', { node: sub_job.workflow.launcher }));
			}
			if (launcher_node.type == 'controller') {
				// switch meaning of node/sub-node from here on in, as the context is now the controller node
				this.updateWorkflowController({ job, workflow, sub_node: node, sub_job, node: launcher_node });
			}
		}
		
		if (sub_job.workflow.redirect) {
			// special redirect to custom node (i.e. from suspend/resume action)
			var dest = Tools.findObject( workflow.nodes, { id: sub_job.workflow.redirect } );
			if (dest) {
				self.logWorkflow(job, node.id, self.getJobMetaMessage('workflow.node_resume_redirect', dest));
				self.runWorkflowNode({
					job: job,
					node: dest,
					overrides: Tools.copyHash(overrides, true),
					context: sub_job // pass entire job object as context for potential controllers (split, decision, etc.)
				});
			}
			else {
				// should never happen
				return this.abortJob(job, this.getErrorMessage('workflow_node.resume_redirect_not_found', { node: sub_job.workflow.redirect }));
			}
		}
		else {
			// compile a list of acceptable wire conditions based on job result
			var conditions = this.getCompletedJobConditions(sub_job);
			
			// run nodes connected to us (skip actions/limits, also skip continue condition, as it is handled elsewhere)
			// populate and pass along an `input` object in opts.overrides
			Tools.findObjects( workflow.connections, { source: node.id }).forEach( function(conn) {
				var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
				if (!dest) return; // should never happen
				if (dest.type.match(/^(action|limit)$/)) return; // skip these node types here
				if (!conn.condition || !conditions.includes(conn.condition)) return; // certain conditions apply
				
				self.logWorkflow(job, node.id, self.getJobMetaMessage('workflow.node_wire_launch', {
					type: dest.type,
					id: dest.id,
					condition: conn.condition
				}));
				self.runWorkflowNode({
					job: job,
					node: dest,
					overrides: Tools.copyHash(overrides, true),
					context: sub_job // pass entire job object as context for potential controllers (split, decision, etc.)
				});
				
				if (!workflow.state[conn.id]) workflow.state[conn.id] = {};
				workflow.state[conn.id].completed = Tools.timeNow();
			} ); // foreach connection
		}
		
		// tick the workflow in the next thread, to allow sub-job to finish completely
		process.nextTick( function() {
			// tick the workflow to see if it is finished
			self.tickWorkflow(job);
		} ); // tick
	}
	
	updateWorkflowController(opts) {
		// update controller after sub-job completion
		// node is now the controller node, sub_node is the event/job node
		var self = this;
		var { job, workflow, node, sub_job, sub_node } = opts;
		var state = workflow.state[ node.id ];
		
		if (!state) {
			// should never happen
			return this.abortJob(job, this.getErrorMessage('workflow_controller.state_not_found', { node: node.id }));
		}
		if (!state.active) {
			// can happen if a user does a resume jump to a controlled node
			return;
		}
		opts.state = state;
		
		var type = node.data.controller;
		var func = 'updateWFController_' + type;
		if (this[func]) this[func](opts);
	}
	
	updateWFController_multiplex(opts) {
		// fire "continue" wire if all mutiplex jobs completed
		var self = this;
		var { job, workflow, node, state, sub_job, sub_node } = opts;
		
		// advance counter for each job completed
		state.count++;
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_progress', {
			controller: 'multiplex',
			count: state.count,
			total: state.max
		}));
		if (state.count < state.max) return; // more jobs still running
		
		// controller is complete
		state.active = false;
		state.completed = Tools.timeNow();
		
		// launch connected nodes if continue percentage is met
		this.continueWFController(opts);
	}
	
	updateWFController_repeat(opts) {
		// update repeat controller after job completion
		var self = this;
		var { job, workflow, node, state, sub_job, sub_node } = opts;
		
		// advance counter for each job completed
		state.count++;
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_progress', {
			controller: 'repeat',
			count: state.count,
			total: state.max
		}));
		if (state.count < state.max) return; // more jobs still running
		
		// controller is complete
		state.active = false;
		state.completed = Tools.timeNow();
		
		// launch connected nodes if continue percentage is met
		this.continueWFController(opts);
	}
	
	updateWFController_split(opts) {
		// update split controller after job completion
		var self = this;
		var { job, workflow, node, state, sub_job, sub_node } = opts;
		
		// advance counter for each job completed
		state.count++;
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_progress', {
			controller: 'split',
			count: state.count,
			total: state.max
		}));
		if (state.count < state.max) return; // more jobs still running
		
		// controller is complete
		state.active = false;
		state.completed = Tools.timeNow();
		
		// launch connected nodes if continue percentage is met
		this.continueWFController(opts);
	}
	
	continueWFController(opts) {
		// fire "continue" wires if N%+ jobs completed successfully
		var self = this;
		var { job, workflow, node, state, sub_job, sub_node } = opts;
		
		// check continue percentage
		var min_pct = node.data.continue || 0;
		var num_success = 0;
		var controller = node.data.controller;
		
		(workflow.jobs[ sub_node.id ] || []).forEach( function(stub) {
			if (!stub.code) num_success++;
		} );
		
		var success_pct = Math.floor( (num_success / (state.max || 1)) * 100 );
		
		if (success_pct < min_pct) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_below_threshold', {
				controller,
				count: num_success,
				percent: success_pct,
				minimum: min_pct
			}));
			return;
		}
		else if (num_success < state.max) {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_met_threshold', {
				controller,
				count: num_success,
				percent: success_pct,
				minimum: min_pct
			}));
		}
		else {
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.controller_jobs_completed', {
				controller,
				count: num_success,
				percent: success_pct
			}));
		}
		
		// find all attached wires to event/job sub_node with "continue" condition
		var conns = Tools.findObjects( workflow.connections, { source: sub_node.id, condition: "continue" });
		if (!conns.length) {
			// could totally happen
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.continue_output_missing'));
			return;
		}
		
		var log_key = (conns.length == 1) ? 'workflow.continue_launch_one' : 'workflow.continue_launch_many';
		this.logWorkflow(job, node.id, this.getJobMetaMessage(log_key, { count: conns.length }));
		
		conns.forEach( function(conn) {
			var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
			if (!dest) {
				// should never happen
				self.logWorkflow(job, node.id, self.getJobMetaMessage('workflow.continue_destination_not_found', { id: conn.dest }));
				return;
			}
			self.runWorkflowNode({
				job: job,
				node: dest,
				condition: "continue" // for actions
			});
			
			// light up continue condition entity (cosmetic)
			if (!workflow.state[conn.id]) workflow.state[conn.id] = {};
			workflow.state[conn.id].completed = Tools.timeNow();
		} );
	}
	
	tickWorkflow(job) {
		// see if workflow has anything going on, otherwise end it
		var self = this;
		var workflow = job.workflow;
		var state = workflow.state;
		var details = this.jobDetails[job.id];
		
		if (job.complete) return; // sanity
		job.updated = Tools.timeNow(); // keep job alive
		job.progress = 0;
		
		if (!workflow.jobs) workflow.jobs = {};
		if (!workflow.state) state = workflow.state = {};
		
		// check running jobs and track cpu/mem, as well as progress
		var num_active_jobs = 0;
		var cpu = 0;
		var mem = 0;
		var slots = {};
		
		// pre-sort completed jobs into node slots and create zeroed slots for jobs in progress
		for (var node_id in workflow.jobs) {
			var count = workflow.jobs[node_id].length;
			slots[node_id] = { count: count, progress: 1.0 * count };
		}
		
		// now check all active jobs
		Object.values(this.activeJobs).forEach( function(sub_job) {
			if (sub_job.workflow && sub_job.workflow.job && (sub_job.workflow.job == job.id)) {
				num_active_jobs++;
				if (sub_job.cpu) cpu += sub_job.cpu.current || 0;
				if (sub_job.mem) mem += sub_job.mem.current || 0;
				
				var slot = slots[ sub_job.workflow.node ];
				if (slot) {
					slot.count++;
					slot.progress += sub_job.progress || 0;
				}
			} // one of ours
		} ); // foreach job
		
		// compute final progress
		Object.values(slots).forEach( function(slot) {
			job.progress += (slot.progress / (slot.count || 1));
		} );
		job.progress /= (Tools.numKeys(slots) || 1);
		
		// populate cpu/mem based on our sub-jobs
		if (job.cpu) {
			if (cpu < job.cpu.min) job.cpu.min = cpu;
			if (cpu > job.cpu.max) job.cpu.max = cpu;
			job.cpu.total += cpu;
			job.cpu.count++;
			job.cpu.current = cpu;
		}
		else {
			job.cpu = { min: cpu, max: cpu, total: cpu, count: 1, current: cpu };
		}
		
		if (job.mem) {
			if (mem < job.mem.min) job.mem.min = mem;
			if (mem > job.mem.max) job.mem.max = mem;
			job.mem.total += mem;
			job.mem.count++;
			job.mem.current = mem;
		}
		else {
			job.mem = { min: mem, max: mem, total: mem, count: 1, current: mem };
		}
		
		if (num_active_jobs) return; // we still got stuff going on
		
		if (job.workflow.aborted) {
			// job was aborted, so use that code and description
			job.code = 'abort';
			job.description = job.workflow.aborted;
			delete job.workflow.aborted;
		}
		else {
			// not aborted, so also check nodes, as some may have an active state
			var num_active_nodes = 0;
			var num_node_errors = 0;
			
			for (var key in state) {
				if (state[key].active) {
					num_active_nodes++;
					this.tickWorkflowNode({job, node: key});
				}
				else if (state[key].loading) {
					// node is loading (job replay)
					num_active_nodes++;
				}
				if (state[key].error) num_node_errors++;
			}
			if (num_active_nodes) return; // nodes still active
			
			// okay, workflow is really done
			this.logWorkflow(job, null, this.getJobMetaMessage('workflow.completed'));
			
			// compute final result based on jobs
			var num_jobs = 0;
			var num_success = 0;
			var sub_fails = {};
			var code_map = Tools.copyHashRemoveProto({ warning: 'warning', abort: 'abort', critical: 'critical' });
			
			for (var node_id in job.workflow.jobs) {
				job.workflow.jobs[node_id].forEach( function(sub_job) {
					if (sub_job.retried) return; // ignore retries for computing result
					num_jobs++;
					
					if (!sub_job.code) num_success++;
					else {
						// track resolved codes for preserve_sev below
						var rcode = code_map[sub_job.code] || 'user';
						if (!sub_fails[rcode] || (sub_fails[rcode].completed < sub_job.completed)) {
							sub_fails[rcode] = sub_job;
						}
					}
				} );
			}
			
			var ui = this.config.getPath('ui.server.misc.workflow_results');
			if (num_success == num_jobs) {
				// all jobs suceeded, but other node types may be in an error state
				if (num_node_errors) {
					job.code = 'warning';
					job.description = ui.node_warnings;
				}
				else {
					job.code = 0;
					job.description = ui.success;
				}
			}
			else if (job.opts && job.opts.includes('preserve_sev') && Tools.firstKey(sub_fails)) {
				// preserve highest "severity" failure from sub-jobs
				var failure_code = ['critical', 'abort', 'user', 'warning'].find( code => !!sub_fails[code] );
				var failed_job = sub_fails[failure_code];
				
				job.code = (failure_code == 'user') ? failed_job.code : failure_code;
				job.description = Tools.sub(ui.sub_job_result, {
					id: String(failed_job.id),
					description: failed_job.description || ui.no_description
				});
			}
			else if (num_success) {
				job.code = 'warning';
				job.description = ui.some_jobs_failed;
			}
			else {
				job.code = 1;
				job.description = ui.all_jobs_failed;
			}
		}
		
		// copy completed sub-job data and files into top-level job
		if (!details.data) details.data = {};
		if (!details.files) details.files = [];
		
		var ok_bubble_data = (!job.opts || !job.opts.includes('isolate_data'));
		var ok_bubble_files = (!job.opts || !job.opts.includes('isolate_files'));
		
		Object.values(workflow.jobs).forEach( function(jobs) {
			(jobs || []).forEach( function(stub) {
				if (stub.retried) return; // ignore retries when bubbling up data
				
				// handle upgrade migration (FUTURE: remove this on next release)
				if (!('leaf' in stub)) stub.leaf = true;
				
				if (ok_bubble_files && stub.leaf && stub.files && stub.files.length) {
					details.files = details.files.concat(stub.files);
				}
				if (ok_bubble_data && stub.leaf && details.wfJobData[stub.id]) {
					self.mergeConcatInto(details.data, details.wfJobData[stub.id]);
				}
			} ); // foreach job
		} ); // foreach node
		
		// only top-level workflows promote shared workflowData into their output
		// sub-workflows keep it separate so parent nodes and joins receive only job results
		if (!workflow.job) {
			Tools.mergeHashInto( details.data, details.workflowData );
			delete details.workflowData;
		}
		
		// cleanup
		delete details.wfJobData;
		
		// and we're done
		job.complete = true;
		job.state = 'complete';
		this.finishJob(job);
	}
	
	tickWorkflowNode(opts) {
		// tick single workflow node (id or object)
		// opts: { job, node }
		var self = this;
		var { job, node } = opts;
		var workflow = job.workflow;
		if (job.complete || job.workflow.aborted) return; // sanity
		
		if (typeof(node) == 'string') {
			node = opts.node = Tools.findObject( workflow.nodes, { id: node } ) || {};
		}
		
		var func = 'tickWFNode_' + node.type;
		if (this[func]) this[func](opts);
	}
	
	tickWFNode_controller(opts) {
		// tick controller (approx once per second)
		// opts: { job, node }
		var self = this;
		var { job, node } = opts;
		var workflow = job.workflow;
		var state = workflow.state[ node.id ];
		
		if (!state) return; // sanity
		opts.state = state;
		
		var type = node.data.controller;
		var func = 'tickWFController_' + type;
		if (this[func]) this[func](opts);
	}
	
	tickWFController_wait(opts) {
		// tick wait controller
		// opts: { job, node, state }
		var self = this;
		var { job, node, state } = opts;
		var workflow = job.workflow;
		var details = this.jobDetails[job.id];
		
		if (!state.active || !state.start) return; // sanity
		
		// has enough time passed?
		var now = Tools.timeNow();
		if ((now - state.start < node.data.wait) && !state.skip) return; // nope
		
		state.active = false;
		state.completed = Tools.timeNow();
		this.jobsChanged = true;
		
		// recover overrides if previously stashed
		if (details.wfJobData[node.id]) {
			opts.overrides = details.wfJobData[node.id];
			delete details.wfJobData[node.id];
		}
		
		// find all attached wires to controller as outputs
		var conns = Tools.findObjects( workflow.connections, { source: node.id });
		if (!conns.length) {
			// could totally happen
			this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.wait_output_missing'));
			return;
		}
		
		conns.forEach( function(conn) {
			var dest = Tools.findObject( workflow.nodes, { id: conn.dest } );
			if (!dest) {
				// should never happen
				self.logWorkflow(job, node.id, self.getJobMetaMessage('workflow.wait_destination_not_found', { id: conn.dest }));
				return;
			}
			self.runWorkflowNode({
				job: job,
				node: dest,
				source: node,
				overrides: opts.overrides
			});
		} );
	}
	
	tickWFController_join(opts) {
		// tick join controller
		// detect idle state (no jobs or wait controllers active)
		var self = this;
		var { job, node, state } = opts;
		var workflow = job.workflow;
		var details = this.jobDetails[job.id];
		
		if (!state.active) return; // sanity
		
		// check running jobs
		var num_active_jobs = 0;
		
		Object.values(this.activeJobs).forEach( function(sub_job) {
			if (sub_job.workflow && sub_job.workflow.job && (sub_job.workflow.job == job.id)) {
				num_active_jobs++;
			} // one of ours
		} ); // foreach job
		
		// still stuff going on
		if (num_active_jobs) return;
		
		// now check for any active "wait" controllers, as they may be a prelude to a job
		var num_active_waits = 0;
		
		for (var key in workflow.state) {
			if (workflow.state[key].active) {
				var temp_node = Tools.findObject( workflow.nodes, { id: key } );
				if (temp_node && (temp_node.type == 'controller') && (temp_node.data.controller == 'wait')) num_active_waits++;
			}
		}
		
		// stuff waiting on other stuff
		if (num_active_waits) return;
		
		// workflow appears to be idle, so deactivate ourselves to allow flow to complete
		this.logWorkflow(job, node.id, this.getJobMetaMessage('workflow.join_deactivating'));
		state.active = false;
	}
	
	countTotalWFJobs(job) {
		// count total running and completed workflow sub-jobs
		var count = this.findActiveJobsDeep({ 'workflow.job': job.id }).length;
		
		if (job.workflow.jobs) {
			for (var node_id in job.workflow.jobs) {
				count += job.workflow.jobs[node_id].length || 0;
			}
		}
		
		return count;
	}
	
	abortWorkflow(job, reason) {
		// abort all sub-jobs and let parent job complete naturally
		var self = this;
		if (job.complete || job.workflow.aborted) return; // sanity check
		
		// abort may come very early, so we may need to init some things
		if (!job.workflow.state) job.workflow.state = {};
		if (!job.workflow.jobs) job.workflow.jobs = {};
		
		// store sub-job output in details, so it isn't synced to clients every second
		var details = this.jobDetails[job.id];
		if (details && !details.wfJobData) details.wfJobData = {};
		
		this.logWorkflow(job, null, this.getJobMetaMessage('workflow.aborting', { reason: String(reason) }));
		
		// deactivate all controllers here
		Tools.findObjectsDeep( job.workflow.nodes, { type: 'controller' } ).forEach( function(node) {
			var state = job.workflow.state[node.id];
			if (state && state.active) state.active = false;
		} );
		
		// prevent subsequent launches, and stash abort reason for later
		job.workflow.aborted = reason;
		
		// abort all sub-jobs
		var num_jobs = 0;
		Object.values(this.activeJobs).forEach( function(sub_job) {
			if (sub_job.workflow && sub_job.workflow.job && (sub_job.workflow.job == job.id)) {
				self.logWorkflow(job, null, self.getJobMetaMessage('workflow.job_aborting', { id: sub_job.id }));
				self.abortJob(sub_job, reason);
				num_jobs++;
			} // one of ours
		} ); // foreach job
		
		// if no sub-jobs were aborted, tick right now to save time
		if (!num_jobs) this.tickWorkflow(job);
	}
	
} // class Workflows

module.exports = Workflows;
