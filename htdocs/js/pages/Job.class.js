// Job Details Page

// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

Page.Job = class Job extends Page.PageUtils {
	
	onInit() {
		// called once at page load
		this.colors = app.colors;
		this.header_bar_width = 175;
		
		// throttle this API call for dealing with heavy jobs
		this.getWorkflowQueueSummaryDebounce = debounce( this.getWorkflowQueueSummary.bind(this), 1000 );
		this.getAdditionalJobsDebounce = debounce( this.getAdditionalJobs.bind(this), 1000 );
		this.renderWorkflowJobsDebounce = debounce( this.renderWorkflowJobs.bind(this), 1000 );
	}
	
	onActivate(args) {
		// page activation
		if (!this.requireLogin(args)) return true;
		
		if (!args) args = {};
		this.args = args;
		
		app.showSidebar(true);
		app.setHeaderTitle( '...' );
		
		this.job = null;
		this.converter = new AnsiUp();
		this.liveLogReady = false;
		this.snapEpoch = null;
		this.emptyLogMessage = false;
		this.emptyLogAttempts = 0;
		this.redraw = "";
		this.metaRowCount = 0;
		
		this.loading();
		app.api.get( 'app/get_job', { id: args.id }, this.receive_job.bind(this), this.fullPageError.bind(this) );
		return true;
	}
	
	receive_job(resp) {
		// render job details
		this.token = resp.token;
		this.job = resp.job;
		var job = this.job;
		var self = this;
		
		if (!this.active) return; // sanity
		
		var is_workflow = this.isWorkflow = (job.type == 'workflow');
		var is_sub_job = !!(job.workflow && job.workflow.job);
		var is_adhoc = is_sub_job && (job.type == 'adhoc');
		this.workflow = this.isWorkflow ? this.job.workflow : null;
		
		// we need the event present
		this.event = find_object( app.events, { id: this.job.event } );
		
		// sanity
		if (!job.timelines) job.timelines = {};
		if (!job.timelines.second) job.timelines.second = [];
		if (!job.timelines.minute) job.timelines.minute = [];
		
		// var event = find_object(app.events, { id: job.event }) || { title: job.event };
		var icon = '';
		
		if (job.final) {
			// complete
			this.live = false;
			
			if (job.icon) icon = job.icon;
			else if (job.invisible) icon = 'selection-ellipse';
			else {
				if (is_workflow) icon = 'clipboard';
				else icon = 'timer';
			
				icon += '-' + (job.code ? 'alert' : 'check') + '-outline';
			}
			// app.setHeaderTitle( '<i class="mdi mdi-timer-' + (job.code ? 'alert' : 'check') + '-outline">&nbsp;</i>Completed Job' );
			app.setWindowTitle( substitute(config.ui.titles.completed_job, { id: job.id }) );
			
			if (job.timelines && job.timelines.minute && job.timelines.minute.length) {
				// completed job: default snap to first minute
				this.snapEpoch = job.timelines.minute[0].epoch;
			}
		}
		else {
			// in progress
			this.live = true;
			if (job.invisible) icon = 'selection-ellipse';
			else icon = is_workflow ? 'clipboard-play-outline' : 'timer-play-outline';
			// app.setHeaderTitle( '<i class="mdi mdi-timer-play-outline">&nbsp;</i>Live Job Progress' );
			app.setWindowTitle( substitute(config.ui.titles.live_job_progress, { id: job.id }) );
		}
		
		// construct nav bar
		var nav_items = [];
		if (is_sub_job) nav_items.push({ icon: 'clipboard-play-outline', title: substitute(config.ui.nav.workflow_job_id.title, { id: encode_entities(job.workflow.job) }), loc: '#Job?id=' + job.workflow.job });
		
		if (job.test) nav_items.push({ icon: icon, title: substitute(config.ui.nav.test_job_id.title, { id: encode_entities(job.id) }) });
		else if (is_workflow) nav_items.push({ icon: icon, title: substitute(config.ui.nav.workflow_job_id.title, { id: encode_entities(job.id) }) });
		else nav_items.push({ icon: icon, title: substitute(config.ui.nav.job_id.title, { id: encode_entities(job.id) }) });
		
		if (job.final) {
			// job is complete
			var jargs = this.getJobResultArgs(job);
			nav_items.push(
				{ type: 'badge', color: jargs.color, icon: jargs.icon, title: jargs.text }
			);
		}
		else {
			// job in progress
			var bwidth = this.header_bar_width;
			nav_items.push(
				'<div class="progress_bar_container" id="d_live_progress_bar_cont" style="width:' + bwidth + 'px;" role="progressbar">' + 
					'<div class="progress_bar_label first_half" style="width:' + bwidth + 'px;"></div>' + 
					'<div class="progress_bar_inner" style="width:0px;">' + 
						'<div class="progress_bar_label second_half" style="width:' + bwidth + 'px;"></div>' + 
					'</div>' + 
				'</div>'
			);
		}
		
		app.setHeaderNav( nav_items );
		
		var html = '';
		
		if (job.final) {
			// show completion banner at top
			var banner_class = 'success';
			var banner = config.ui.labels.job_banner;
			if (job.code) {
				banner_class = 'error';
				if (job.code == 'warning') banner_class = 'warning';
				else if (job.code == 'critical') banner_class = 'critical';
				else if (job.code == 'abort') banner_class = 'abort';
			}
			else {
				if ((Math.abs(app.epoch - job.completed) < 5) && app.user.effects) this.confettiParty();
			}
			
			// icon for banner
			var banner_icon = '';
			switch (banner_class) {
				case 'success': banner_icon = 'check-circle'; break;
				case 'warning': banner_icon = 'alert-rhombus'; break;
				case 'error': banner_icon = 'alert-decagram'; break;
				case 'critical': banner_icon = 'fire-alert'; break;
				case 'abort': banner_icon = 'cancel'; break;
			}
			
			var description = job.description ? encode_entities(job.description) : (job.code ? banner.unknown_error : banner.success);
			if (job.code) description = substitute(banner[banner_class], { description, code: encode_entities(String(job.code)) });
			
			// render inline banner
			html += '<div class="box message inline ' + banner_class + '">';
				html += '<div class="message_inner">';
					html += '<div id="d_job_banner_tags" style="float:right;"></div>';
					html += '<i class="mdi mdi-' + banner_icon + '">&nbsp;&nbsp;&nbsp;</i>';
					html += description;
				html += '</div>';
			html += '</div>';
		} // complete
		
		// nice retry count
		var nice_retry_count = config.ui.labels.job_initial_parens;
		if (job.retry_count) {
			nice_retry_count = '<i class="mdi mdi-refresh">&nbsp;</i>' + substitute(config.ui.labels.job_retry, { count: commify(job.retry_count) });
			if (job.retry_prev) {
				nice_retry_count += ' (<a href="#Job?id=' + job.retry_prev + '">' + config.ui.links.previous + '</a>)';
			}
		}
		
		// check if user will be notified on job completion
		var notify_me = !!find_object( job.actions, { condition: 'complete', type: 'email', email: app.user.email } );
		var notify_icon = notify_me ? 'checkbox-marked-circle-outline' : 'email-outline';
		var summary = config.ui.labels.job_summary;
		
		// summary
		html += '<div id="d_job_summary" class="box">';
			html += '<div class="box_title grid">';
				// html += 'Job Summary';
				
				if (job.final) {
					// job is complete
					if (job.test) html += '<div class="btg_title">' + config.ui.titles.test_summary + '</div>';
					else {
						var summary_title = config.ui.titles.job_summary;
						if (job.label && ((job.type != 'adhoc') || ('plabel' in job))) summary_title = substitute(config.ui.titles.job_summary_with_label, { label: encode_entities(job.label) });
						html += '<div class="btg_title">' + summary_title + '</div>';
					}
					
					html += '<div class="btg_buttons">';
						if (job.event && find_object(app.events, { id: job.event })) {
							html += '<div class="button icon" title="' + encode_attrib_entities(config.ui.tooltips.run_job_again) + '" onClick="$P().do_confirm_run_again()"><i class="mdi mdi-run-fast"></i></div>';
							html += '<div class="button icon secondary" title="' + encode_attrib_entities(config.ui.tooltips.edit_event) + '" onClick="$P().do_edit_event()"><i class="mdi mdi-file-edit-outline"></i></div>';
						}
						if (app.hasPrivilege('create_tickets') && app.hasPrivilege('edit_tickets')) {
							html += '<div id="d_btn_job_ticket_actions" class="button icon secondary sm_hide" title="' + encode_attrib_entities(config.ui.tooltips.ticket_actions) + '" onClick="$P().popupTicketActions()"><i class="mdi mdi-text-box-plus-outline"></i></div>';
						}
						html += '<div class="button icon secondary" title="' + encode_attrib_entities(config.ui.tooltips.update_job_tags) + '" onClick="$P().do_update_tags(this)"><i class="mdi mdi-tag-plus-outline"></i></div>';
						html += '<div class="button icon danger" title="' + encode_attrib_entities(config.ui.tooltips.delete_job) + '" onClick="$P().do_delete_job()"><i class="mdi mdi-trash-can-outline"></i></div>';
					html += '</div>'; // btg_buttons
				}
				else {
					// job is in progress
					html += '<div class="btg_title job_status"><i class="mdi mdi-autorenew mdi-spin">&nbsp;</i><span id="d_live_status">' + (job.status ? strip_html(job.status) : config.ui.titles.job_in_progress) + '</span></div>';
					html += '<div class="btg_buttons">';
						html += '<div class="button" id="btn_job_notify" onClick="$P().do_notify_me()"><i class="mdi mdi-' + notify_icon + '">&nbsp;</i>' + config.ui.buttons.notify_me + '</div>';
						html += '<div class="button danger" onClick="$P().do_abort_job()"><i class="mdi mdi-cancel">&nbsp;</i>' + config.ui.buttons.abort_job + '</div>';
					html += '</div>'; // btg_buttons
				}
			html += '</div>';
			
			html += '<div class="box_content table">';
				html += '<div class="summary_grid">';
				
					// row 1
					html += '<div>';
						html += '<div class="info_label">' + summary.job_id + '</div>';
						html += '<div class="info_value monospace">' + this.getNiceCopyableID(job.id) + '</div>';
					html += '</div>';
					
					html += '<div>';
						html += '<div class="info_label">' + summary.category + '</div>';
						html += '<div class="info_value">' + this.getNiceCategory(job.category, true) + '</div>';
					html += '</div>';
					
					html += '<div>';
						html += '<div class="info_label">' + summary.targets + '</div>';
						html += '<div class="info_value">' + this.getNiceTargetList(job.targets, true) + '</div>';
					html += '</div>';
					
					html += '<div>';
						html += '<div class="info_label">' + summary.state + '</div>';
						html += '<div class="info_value" id="d_live_state">' + this.getNiceJobState(job) + '</div>';
					html += '</div>';
					
					// row 2
					html += '<div>';
						html += '<div class="info_label">' + summary.event + '</div>';
						html += '<div class="info_value">' + this.getNiceJobEvent(job, true) + '</div>';
					html += '</div>';
					
					html += '<div>';
						html += '<div class="info_label">' + summary.plugin + '</div>';
						html += '<div class="info_value">' + this.getNicePlugin(job.plugin, true) + '</div>';
					html += '</div>';
					
					html += '<div>';
						html += '<div class="info_label">' + summary.server + '</div>';
						html += '<div class="info_value" id="d_live_server">' + this.getNiceServer(job.server, true) + '</div>';
					html += '</div>';
					
					html += '<div>';
						html += '<div class="info_label">' + summary.started + '</div>';
						html += '<div class="info_value">' + this.getRelativeDateTime( job.started, true ) + '</div>';
					html += '</div>';
					
					// row 3
					html += '<div>';
						html += '<div class="info_label">' + summary.parent_workflow + '</div>';
						html += '<div class="info_value">' + this.getNiceWorkflowJob(job.workflow, true) + '</div>';
					html += '</div>';
					
					html += '<div>';
						html += '<div class="info_label">' + summary.linked_job + '</div>';
						html += '<div class="info_value">' + this.getNiceJob(job.parent ? job.parent.job : '', true) + '</div>';
					html += '</div>';
					
					html += '<div>';
						html += '<div class="info_label">' + summary.avg_cpu + '</div>';
						html += '<div class="info_value" id="d_live_cpu"><i class="mdi mdi-chip">&nbsp;</i>' + this.getNiceJobAvgCPU(job) + '</div>';
					html += '</div>';
					
					html += '<div>';
						if (job.final) {
							html += '<div class="info_label">' + summary.completed + '</div>';
							html += '<div class="info_value">' + this.getRelativeDateTime( job.completed, true ) + '</div>';
						}
						else {
							html += '<div class="info_label">' + summary.remaining_time + '</div>';
							html += '<div class="info_value"><span id="s_live_remain"></span></div>';
						}
					html += '</div>';
					
					// row 4
					html += '<div>';
						html += '<div class="info_label">' + summary.source + '</div>';
						html += '<div class="info_value">' + this.getNiceJobSource(job) + '</div>';
					html += '</div>';
					
					html += '<div>';
						html += '<div class="info_label">' + summary.attempt + '</div>';
						html += '<div class="info_value">' + nice_retry_count + '</div>';
					html += '</div>';
					
					html += '<div>';
						html += '<div class="info_label">' + summary.avg_mem + '</div>';
						html += '<div class="info_value" id="d_live_mem"><i class="mdi mdi-memory">&nbsp;</i>' + this.getNiceJobAvgMem(job) + '</div>';
					html += '</div>';
					
					html += '<div>';
						html += '<div class="info_label">' + summary.elapsed_time + '</div>';
						html += '<div class="info_value"><span id="s_live_elapsed">' + this.getNiceJobElapsedTime(job) + '</span></div>';
					html += '</div>';
					
				html += '</div>';
			html += '</div>';
		html += '</div>';
		
		// workflow preview
		if (is_workflow) {
			html += '<div class="box">';
			html += '<div class="box_content">';
			html += '<div class="wf_container job_preview" id="d_wf_container" style="height:50vh; min-height:400px;">';
			
			html += `<div class="wf_grid_header">
				<div class="wf_title left"><i class="mdi mdi-clipboard-play-outline">&nbsp;</i>${config.ui.titles.workflow_run}</div>
				<div class="button secondary right" onClick="$P().goEditWorkflow()"><i class="mdi mdi-clipboard-edit-outline">&nbsp;</i>${config.ui.buttons.edit_workflow_map}</div>
				<div class="clear"></div>
			</div>`;
			
			html += `<div class="wf_grid_footer">
				<div class="button icon left" onClick="$P().wfZoomAuto()" title="${encode_attrib_entities(config.ui.tooltips.wf_zoom_auto)}"><i class="mdi mdi-home"></i></div>
				<div class="button icon left" id="d_btn_wf_zoom_out" onClick="$P().wfZoomOut()" title="${encode_attrib_entities(config.ui.tooltips.wf_zoom_out)}"><i class="mdi mdi-magnify-minus"></i></div>
				<div class="button icon left" id="d_btn_wf_zoom_in" onClick="$P().wfZoomIn()" title="${encode_attrib_entities(config.ui.tooltips.wf_zoom_in)}"><i class="mdi mdi-magnify-plus"></i></div>
				<div class="wf_zoom_msg left tablet_hide"></div>
				<div class="clear"></div>
			</div>`;
			
			html += '</div>'; // wf_container
			html += '</div>'; // box_content
			html += '</div>'; // box
			
			html += '<div class="box toggle" id="d_job_wf_jobs">';
				html += '<div class="box_title">';
					html += '<i></i><span>' + config.ui.titles.workflow_jobs + '</span>';
				html += '</div>';
				html += '<div class="box_content table">';
					// html += '<div class="loading_container"><div class="loading"></div></div>';
				html += '</div>'; // box_content
			html += '</div>'; // box
		} // workflow
		
		// actions (hidden unless needed)
		html += '<div class="box toggle" id="d_job_actions" style="display:none">';
			html += '<div class="box_title">';
				html += '<i></i><span>' + config.ui.titles.job_actions + '</span>';
			html += '</div>';
			html += '<div class="box_content table">';
				// html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// limits (hidden unless needed)
		html += '<div class="box toggle" id="d_job_limits" style="display:none">';
			html += '<div class="box_title" style="color:var(--red);">';
				html += '<i></i><span>' + config.ui.titles.job_limits_exceeded + '</span>';
			html += '</div>';
			html += '<div class="box_content table">';
				// html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// alerts (hidden unless needed)
		html += '<div class="box toggle" id="d_job_alerts" style="display:none">';
			html += '<div class="box_title" style="color:var(--red);">';
				html += '<i></i><span>' + config.ui.titles.server_alerts + '</span>';
			html += '</div>';
			html += '<div class="box_content table">';
				html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// snapshots (hidden unless needed)
		html += '<div class="box toggle" id="d_job_snapshots" style="display:none">';
			html += '<div class="box_title">';
				html += '<i></i><span>' + config.ui.titles.server_snapshots + '</span>';
			html += '</div>';
			html += '<div class="box_content table">';
				html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// tickets (hidden unless needed)
		html += '<div class="box toggle" id="d_job_tickets" style="display:none">';
			html += '<div class="box_title">';
				html += '<i></i><span>' + config.ui.titles.job_tickets + '</span>';
			html += '</div>';
			html += '<div class="box_content table">';
				html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// additional jobs (completed job only)
		if (job.final && job.jobs && job.jobs.length) {
			html += '<div class="box toggle" id="d_job_add_jobs">';
				html += '<div class="box_title">';
					html += '<i></i><span>' + config.ui.titles.additional_jobs + '</span>';
				html += '</div>';
				html += '<div class="box_content table">';
					html += '<div class="loading_container"><div class="loading"></div></div>';
				html += '</div>'; // box_content
			html += '</div>'; // box
		}
		
		// event parameters (user fields)
		html += '<div class="box toggle" id="d_event_params" style="display:none">';
			html += '<div class="box_title">';
				html += '<i></i><span>' + config.ui.titles.user_parameters + '</span>';
			html += '</div>';
			html += '<div class="box_content table">';
				// html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// plugin parameters
		html += '<div class="box toggle" id="d_job_params" style="display:none">';
			html += '<div class="box_title">';
				html += '<i></i><span></span>';
			html += '</div>';
			html += '<div class="box_content table">';
				// html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// user content (table, html, perf)
		html += '<div class="box toggle" id="d_job_user_table" style="display:none">';
			html += '<div class="box_title"><i></i><span></span></div>';
			html += '<div class="box_content table"></div>';
		html += '</div>'; // box
		html += '<div class="box toggle" id="d_job_user_html" style="display:none">';
			html += '<div class="box_title"><i></i><span></span></div>';
			html += '<div class="box_content table"></div>';
		html += '</div>'; // box
		html += '<div class="box toggle" id="d_job_user_perf" style="display:none">';
			html += '<div class="box_title"><i></i><span>' + config.ui.titles.performance_metrics + '</span></div>';
			html += '<div class="box_content table"></div>';
		html += '</div>'; // box
		html += '<div class="box toggle" id="d_job_user_counters" style="display:none">';
			html += '<div class="box_title"><i></i><span>' + config.ui.titles.performance_counters + '</span></div>';
			html += '<div class="box_content table"></div>';
		html += '</div>'; // box
		
		// uploaded files (completed job only)
		if (job.final && ((job.files && job.files.length) || (job.input && job.input.files && job.input.files.length))) {
			html += '<div class="box toggle" id="d_job_files">';
				html += '<div class="box_title">';
					html += '<i></i><span>' + config.ui.titles.job_files + '</span>';
				html += '</div>';
				html += '<div class="box_content table">';
					html += this.getFileTable();
				html += '</div>'; // box_content
			html += '</div>'; // box
		}
		
		// media previews
		if (job.final && job.files && job.files.length && this.getPreviewableMedia().length) {
			html += '<div class="box toggle" id="d_job_media">';
				html += '<div class="box_title">';
					html += '<i></i><span>' + config.ui.titles.media_previews + '</span>';
				html += '</div>';
				html += '<div class="box_content table">';
				html += '</div>'; // box_content
			html += '</div>'; // box
		}
		
		// job data (input and output)
		if (job.final) {
			var has_input_data = !!(job.input && job.input.data && first_key(job.input.data));
			var has_output_data = !!(job.data && first_key(job.data));
			if (has_input_data || has_output_data) {
				html += '<div class="box_grid double">';
					html += '<div class="box_unit"><div class="box_title"><span>' + config.ui.titles.job_input_data + '</span>' + (has_input_data ? '<div class="button icon right ghost" title="' + encode_attrib_entities(config.ui.tooltips.copy_job_input_data) + '" onClick="$P().copyJobData(this,event)" data-path="input.data"><i class="mdi mdi-clipboard-text-outline"></i></div>' : '') + '</div>' + this.getJobDataDisplay( job.input ? job.input.data : null ) + '</div>';
					html += '<div class="box_unit"><div class="box_title"><span>' + config.ui.titles.job_output_data + '</span>' + (has_output_data ? '<div class="button icon right ghost" title="' + encode_attrib_entities(config.ui.tooltips.copy_job_output_data) + '" onClick="$P().copyJobData(this,event)" data-path="data"><i class="mdi mdi-clipboard-text-outline"></i></div>' : '') + '</div>' + this.getJobDataDisplay( job.data || null ) + '</div>';
				html += '</div>';
			}
		}
		
		if (is_workflow && job.final) {
			// multi-job output and download
			html += '<div class="box" id="d_job_wf_log">';
				html += '<div class="box_title">';
					html += config.ui.titles.workflow_job_outputs;
					html += '<div class="button right" onClick="$P().do_download_wf_log()"><i class="mdi mdi-cloud-download-outline">&nbsp;</i>' + config.ui.buttons.download_dialog + '</div>';
					html += '<div class="clear"></div>';
				html += '</div>';
				html += '<div class="box_content table">';
					html += '<div class="loading_container"><div class="loading"></div></div>';
				html += '</div>'; // box_content
			html += '</div>'; // box
		}
		
		if (!is_workflow) {
			// job log
			html += '<div class="box">';
				html += '<div class="box_title">';
					if (job.final) html += substitute(config.ui.titles.job_output_size, { size: get_text_from_bytes(job.log_file_size || 0) });
					else html += config.ui.titles.live_job_output;
					html += '<div class="button right" onClick="$P().do_view_job_log()"><i class="mdi mdi-open-in-new">&nbsp;</i>' + config.ui.buttons.view_raw + '</div>';
					html += '<div class="button right" onClick="$P().do_download_job_log()"><i class="mdi mdi-cloud-download-outline">&nbsp;</i>' + config.ui.buttons.download_dialog + '</div>';
					html += '<div class="clear"></div>';
				html += '</div>';
				html += '<div class="box_content table">';
					html += '<div id="d_live_job_log" role="log"></div>';
				html += '</div>'; // box_content
			html += '</div>'; // box
			
			// charts
			html += '<div class="box charts" id="d_job_graphs" >';
				html += '<div class="box_title">';
					html += this.getChartSizeSelector('chart_size_quick');
					html += config.ui.titles.job_monitors;
				html += '</div>';
				html += '<div class="box_content table">';
					html += '<div class="chart_grid_horiz ' + (app.getPref('chart_size_quick') || 'medium') + '">';
					
						html += '<div><canvas id="c_live_cpu" class="chart"></canvas></div>';
						html += '<div><canvas id="c_live_mem" class="chart"></canvas></div>';
						
						html += '<div><canvas id="c_live_disk" class="chart"></canvas></div>';
						html += '<div><canvas id="c_live_net" class="chart"></canvas></div>';
					
					html += '</div>';
				html += '</div>';
			html += '</div>';
			
			// process table
			html += '<div class="box">';
				html += '<div class="box_title">';
					html += config.ui.titles.job_processes;
				html += '</div>';
				html += '<div class="box_content table">';
					html += '<div id="d_process_table">' + this.getProcessTable() + '</div>';
				html += '</div>'; // box_content
			html += '</div>'; // box
		} // not workflow
		
		// meta log
		html += '<div class="box" id="d_job_meta">';
			html += '<div class="box_title">';
				html += (is_workflow ? config.ui.titles.workflow_log : config.ui.titles.metadata_log);
				html += '<div class="button right" onClick="$P().do_download_meta_log()"><i class="mdi mdi-cloud-download-outline">&nbsp;</i>' + config.ui.buttons.download_dialog + '</div>';
			html += '</div>';
			html += '<div class="box_content table">';
				html += this.getMetaLog();
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		this.div.html(html).buttonize();
		
		SingleSelect.init( this.div.find('select.sel_chart_size') );
		
		if (!job.final) {
			// in progress
			this.updateLiveJobStats();
			this.setupLiveJobLog();
			this.updateSuspensionStatus();
		}
		else {
			// completed
			this.getCompletedJobLog();
			this.getAdditionalJobs();
			this.getJobTickets();
			this.getJobSnapshots();
			this.renderJobTags();
			this.renderMediaSlideshow();
			if (is_workflow) this.checkLoadWorkflowLog();
		}
		
		this.renderPluginParams('#d_job_params');
		this.renderEventParams();
		
		this.renderJobActions();
		this.setupCharts();
		this.updateUserContent();
		this.getJobAlerts();
		this.setupToggleBoxes();
		this.renderJobLimits();
		
		if (is_workflow) {
			this.setupActiveWorkflow();
			this.renderWorkflowJobs();
		}
		
		// jump straight into dialogs if requested on URL
		if (this.args.resume) this.doResumeJob();
		else if (job.final && this.args.action) this.viewJobActionDetails(0);
	}
	
	checkLoadWorkflowLog() {
		// see if workflow log needs to be loaded
		if (!this.job?.final || !this.isWorkflow) return;
		
		var $elem = this.div.find('#d_job_wf_log');
		if ($elem.data('loaded')) return;
		if (!$elem.visible()) return;
		
		this.getWorkflowLog();
		
		$elem.data('loaded', true);
	}
	
	getWorkflowLog() {
		// show logs from all jobs inline
		var self = this;
		app.api.get( 'app/download_workflow_job_logs', { id: this.job.id, t: this.token, inline: 1 }, function(resp) {
			// Workflow reports contain untrusted job descriptions and output.
			var html = '<div class="markdown-body">' + renderMarkdownText(resp.text) + '</div>';
			self.div.find('#d_job_wf_log > div.box_content').html( html ).buttonize();
			self.highlightCodeBlocks('#d_job_wf_log div.markdown-body');
		} );
	}
	
	do_download_wf_log() {
		// download workflow log report (markdown)
		var job = this.job;
		window.location = app.base_api_url + '/app/download_workflow_job_logs?id=' + job.id + '&t=' + this.token;
	}
	
	updateSuspensionStatus() {
		// show or hide suspension status banner
		// called on page load and jobsChanged
		var $banner = this.div.find('#d_sus_banner');
		
		if (this.job.suspended) {
			// job is suspended
			if ($banner.length) return; // already visible
			var html = '';
			
			html += '<div id="d_sus_banner" class="box message inline suspended" onClick="$P().doResumeJob()">';
				html += '<div class="message_inner" style="cursor:pointer">';
					html += `<div style="float:right"><i class="mdi mdi-play">&nbsp;</i>${config.ui.links.click_to_resume}</div>`;
					html += '<i class="mdi mdi-motion-pause-outline">&nbsp;&nbsp;&nbsp;</i>';
					html += config.ui.labels.job_suspended;
				html += '</div>';
			html += '</div>';
			
			this.div.find('#d_job_summary').before(html);
			app.showMessage('suspended', 'job_suspended_resume', 0, this.doResumeJob.bind(this) );
		}
		else {
			// job is not suspended
			if ($banner.length) $banner.remove();
			
			// only remove our toast, not the workflow (non-clicky) toast
			$('div.toast.suspended.clicky').remove();
		}
	}
	
	doResumeJob(job) {
		// show dialog to resume suspended job
		// collect user fields if necessary
		var self = this;
		var title = 'resume_suspended_job';
		var btn = ['motion-play-outline', config.ui.buttons.resume];
		var html = '';
		
		if (!job) job = this.job;
		if (typeof(job) == 'string') job = app.activeJobs[job];
		if (!job) return; // sanity
		
		if (!job.suspended) return; // sanity -- this is for suspended jobs only
		
		// JH 2026-05-12 experiment: allowing suspend at the event level
		// if (!job.workflow || !job.workflow.job) return; // sanity -- must be wf sub-job
		
		var $toast = $('div.toast.suspended');
		if ($toast.length && !$toast.is(':animated')) $toast.fadeOut( 250, function() { $(this).remove(); } );
		
		// possibly show user fields to collect values
		var fields = [];
		var event = null;
		
		if ((job.state == 'starting') && (job.type != 'adhoc')) {
			// job is starting, so use current job's event's fields
			event = find_object( app.events, { id: job.event } );
			if (event && event.fields) fields = event.fields;
		}
		
		// possibly show list of wf nodes to redirect flow to
		var node_list = null;
		if ((job.state == 'complete') && job.workflow && job.workflow.job) {
			var parent_job = app.activeJobs[job.workflow.job];
			if (parent_job && parent_job.workflow && parent_job.workflow.nodes) {
				node_list = parent_job.workflow.nodes.filter( node => !!node.type.match(/^(event|job)$/) ).map( function(node) {
					if (node.type == 'event') {
						var event = find_object( app.events, { id: node.data.event } ) || { title: substitute(config.ui.menu_bits.event_id_parens, { id: node.data.event }) };
						return {
							id: node.id,
							title: node.data.label || event.title,
							icon: event.icon || 'file-clock-outline'
						};
					}
					else {
						var plugin = find_object( app.plugins, { id: node.data.plugin } ) || { title: substitute(config.ui.menu_bits.plugin_id_parens, { id: node.data.plugin }) };
						return {
							id: node.id,
							title: node.data.label || substitute(config.ui.menu_bits.job_resume_node_title, { plugin: plugin.title, node: node.id }),
							icon: plugin.icon || 'power-plug-outline'
						};
					}
				} );
				if (node_list.length) node_list[0].group = config.ui.menu_bits.resume_jump_to_node;
				else node_list = null; // sanity
			}
		} // node_list
		
		app.clearError();
		
		var prompt = config.ui.messages.resume_current_job_confirm;
		if (job.id != this.job.id) {
			var template = event ? config.ui.messages.resume_event_job_confirm : config.ui.messages.resume_job_confirm;
			prompt = substitute(template, { id: encode_entities(job.id), title: event ? encode_entities(event.title) : '' });
		}
		
		if (fields.length) {
			// event has custom fields and job is starting
			html += `<div class="dialog_intro">${prompt}  ${config.ui.intros.run_event_params}</div>`;
			html += '<div class="dialog_box_content scroll maximize">';
			
			// user form fields
			html += this.getFormRow({
				id: 'd_rj_params',
				content: '<div class="plugin_param_editor_cont">' + this.getParamEditor(fields, job.params) + '</div>',
				// caption: 'Enter values for all the event-defined parameters here.'
			});
			
			html += '</div>';
		}
		else if (node_list) {
			// completing workflow job, present list of nodes to redirect to
			html += `<div class="dialog_intro">${prompt}</div>`;
			html += '<div class="dialog_box_content scroll maximize">';
			
			// node list menu
			html += this.getFormRow({
				id: 'd_rj_redirect',
				content: this.getFormMenuSingle({
					id: 'fe_rj_redirect',
					options: [ { id: '', title: config.ui.menu_bits.resume_flow_normally, icon: 'clipboard-play-outline' } ].concat( node_list ),
					value: ''
				}),
			});
			
			html += '</div>';
		}
		else {
			// no user fields
			html += prompt;
		}
		
		Dialog.confirm( title, html, btn, function(result) {
			if (!result) return;
			app.clearError();
			
			var req = {
				id: job.id
			};
			if (fields.length) {
				req.params = self.getParamValues(fields);
				if (!req.params) return; // validation error
			}
			if (node_list) {
				req.redirect = $('#fe_rj_redirect').val();
			}
			
			Dialog.showProgress( 1.0, 'resume_job' );
			
			app.api.post( 'app/resume_job', req, function(resp) {
				Dialog.hideProgress();
				if (!self.active) return; // sanity
				
				app.showMessage('success', 'job_resumed');
			} ); // api.post
		}); // Dialog.confirm
		
		if (node_list) SingleSelect.init( $('#fe_rj_redirect') );
		
		Dialog.autoResize();
	}
	
	popupTicketActions() {
		// show quick menu for ticket actions
		var self = this;
		
		SingleSelect.popupQuickMenu({
			elem: '#d_btn_job_ticket_actions',
			title: config.ui.titles.ticket_actions,
			items: config.ui.menus.popup_job_tickets,
			value: '',
			nocheck: true,
			
			callback: function(value) {
				self[value]();
			} // callback
			
		}); // popupQuickMenu
	}
	
	doCreateTicket() {
		// create new ticket and attach to job
		var self = this;
		var job = this.job;
		var title = 'create_new_ticket';
		var btn = ['text-box-plus-outline', config.ui.buttons.create_ticket];
		var html = '';
		
		var ticket_template = app.config.new_ticket_template || {};
		
		var event = job.event ? find_object(app.events, { id: job.event }) : { title: config.ui.labels.not_available };
		if (!event) event = { title: config.ui.labels.not_available };
		
		var new_subject = job.code ? 
			substitute(config.ui.labels.job_ticket_failed, { id: job.id, code: job.code, event: event.title }) : 
			substitute(config.ui.labels.job_ticket_success, { id: job.id, event: event.title });
		
		html += `<div class="dialog_intro">${config.ui.intros.job_create_ticket}</div>`;
		html += '<div class="dialog_box_content scroll maximize">';
		
		// subject
		html += this.getFormRow({
			id: 'd_nt_subject',
			content: this.getFormText({
				id: 'fe_nt_subject',
				// spellcheck: 'false',
				value: new_subject
			})
		});
		
		// type
		html += this.getFormRow({
			id: 'd_nt_type',
			content: this.getFormMenuSingle({
				id: 'fe_nt_type',
				options: config.ui.menus.ticket_types,
				value: 'issue',
				// 'data-shrinkwrap': 1
			})
		});
		
		// assigned to
		html += this.getFormRow({
			id: 'd_nt_assignees',
			content: this.getFormMenuMulti({
				id: 'fe_nt_assignees',
				options: app.users.map( function(user) { return { id: user.username, title: user.full_name, icon: user.icon || 'account' }; } ),
				values: [ app.username ],
				auto_add: true,
				// 'data-shrinkwrap': 1
			})
		});
		
		// tags
		html += this.getFormRow({
			id: 'd_nt_tags',
			content: this.getFormMenuMulti({
				id: 'fe_nt_tags',
				options: app.tags,
				values: job.tags || [],
				// 'data-shrinkwrap': 1
			})
		});
		
		// due
		html += this.getFormRow({
			id: 'd_nt_due_preset',
			content: this.getFormMenuSingle({
				id: 'fe_nt_due_preset',
				options: config.ui.menus.new_ticket_dues,
				value: ticket_template.due || '',
				auto_add: true,
				// 'data-shrinkwrap': 1
			})
		});
		
		html += '</div>';
		Dialog.confirm( title, html, btn, function(result) {
			if (!result) return;
			app.clearError();
			
			var ticket = {
				subject: $('#fe_nt_subject').val().trim(),
				template: 'job', // generate ticket body from template
				job: job.id,
				type: $('#fe_nt_type').val(),
				status: 'open',
				category: job.category || '',
				assignees: $('#fe_nt_assignees').val(),
				cc: ticket_template.cc || [],
				notify: ticket_template.notify || [],
				events: [],
				tags: $('#fe_nt_tags').val(),
				due: $('#fe_nt_due_preset').val(),
				server: job.server || ''
			};
			if (!ticket.subject.length) return app.badField('#fe_nt_subject');
			
			Dialog.showProgress( 1.0, 'create_ticket' );
			
			app.api.post( 'app/create_ticket', ticket, function(resp) {
				// now add new ticket id to job
				ticket = resp.ticket;
				
				if (!job.tickets) job.tickets = [];
				job.tickets.push( ticket.id );
				
				app.api.post( 'app/manage_job_tickets', { id: job.id, tickets: job.tickets }, function(resp) {
					Dialog.hideProgress();
					app.cacheBust = hires_time_now();
					app.showMessage('success', 'ticket_created');
					
					// Note: We MUST nav to the ticket id here, as the rest is being indexed in the background
					Nav.go('Tickets?sub=view&id=' + ticket.id);
				} ); // api.post (mjt)
			} ); // api.post (ct)
		}); // Dialog.confirm
		
		MultiSelect.init( $('#fe_nt_assignees, #fe_nt_tags') );
		SingleSelect.init( $('#fe_nt_type, #fe_nt_due_preset') );
		Dialog.autoResize();
		
		$('#fe_nt_subject').focus().get(0).setSelectionRange( new_subject.length, new_subject.length );
	}
	
	doAddToTicket() {
		// attach job to existing ticket
		var self = this;
		var job = this.job;
		var title = 'add_to_ticket';
		var btn = ['text-box-plus-outline', config.ui.buttons.add_to_ticket];
		var html = '';
		var tickets = [];
		
		html += `<div class="dialog_intro">${config.ui.intros.job_add_to_ticket}</div>`;
		html += '<div class="dialog_box_content scroll maximize">';
		
		// ticket picker
		html += this.getFormRow({
			id: 'd_jd_ticket',
			content: this.getFormMenuSingle({
				id: 'fe_jd_ticket',
				options: [ { id: '', title: config.ui.menu_bits.generic_loading } ],
				default_icon: 'text-box-outline',
				value: ''
			}),
		});
		
		html += '</div>';
		Dialog.confirm( title, html, btn, function(result) {
			if (!result) return;
			app.clearError();
			
			var ticket_id = $('#fe_jd_ticket').val();
			if (!ticket_id) return app.badField('#fe_jd_ticket');
			
			if (!job.tickets) job.tickets = [];
			if (job.tickets.includes(ticket_id)) return app.badField('#fe_jd_ticket', config.ui.errors.job_ticket_already_attached);
			
			job.tickets.push( ticket_id );
			
			Dialog.showProgress( 1.0, 'update_ticket' );
			
			app.api.post( 'app/manage_job_tickets', { id: job.id, tickets: job.tickets }, function(resp) {
				// all done
				Dialog.hideProgress();
				app.cacheBust = hires_time_now();
				app.showMessage('success', 'job_added_to_ticket');
				
				// Note: We MUST nav to the ticket id here, as the rest is being indexed in the background
				Nav.go('Tickets?sub=view&id=' + ticket_id);
			} ); // api.post
		}); // Dialog.confirm
		
		SingleSelect.init('#fe_jd_ticket');
		Dialog.autoResize();
		
		// ticket search
		app.api.get( 'app/search_tickets', { query: 'status:open', limit: config.alt_items_per_page }, function(resp) {
			tickets = resp.rows || [];
			
			var items = (resp.rows || []).map( function(ticket) {
				return { id: ticket.id, title: substitute(config.ui.menu_bits.ticket_number_subject, { number: ticket.num, subject: ticket.subject }) };
			} );
			
			if (!items.length) {
				$('#fe_jd_ticket').html( render_menu_options( [{ id: '', title: config.ui.menu_bits.no_tickets_found }], '' ) ).trigger('change');
				return;
			}
			
			// change menu items and fire onChange event for redraw
			$('#fe_jd_ticket').html( render_menu_options( items, items[0].id ) ).trigger('change');
		} ); // api.get
	}
	
	renderEventParams() {
		// render event parameters (user fields)
		var self = this;
		if (!this.event) return; // must be adhoc
		
		var params = this.job.params || {};
		var fields = this.event.fields || [];
		var html = '';
		
		if (!fields.length) return;
		if (this.job.workflow && (this.job.type == 'adhoc')) return; // adhoc wf jobs do not have user fields
		// if (this.job.source.match(/(scheduler|plugin|action|alert)/)) return; // these sources do not populate user fields
		
		html += '<div class="summary_grid">' + this.getParamSummaryGrid(fields, params) + '</div>';
		
		this.div.find('#d_event_params').show().find( '> .box_content').html( html );
	}
	
	copyJobData(elem, event) {
		// copy job input or output data to clipboard
		var path = $(elem).data('path');
		var payload = JSON.stringify( get_path( this.job, path ), null, "\t" );
		
		if (event.altKey) {
			// altKey == download
			var blob = new Blob([payload], { type: "application/json" });
			
			var link = document.createElement("a");
			link.href = URL.createObjectURL(blob);
			link.download = "xyops-job-" + path.replace(/\W+/, '-') + "-" + this.job.id + '.json';
			
			document.body.appendChild(link);
			link.click();
			
			document.body.removeChild(link);
			URL.revokeObjectURL(link.href);
			
			$(elem).find('i.mdi').removeClass().addClass([ 'mdi', 'mdi-clipboard-check-outline' ]);
			app.showMessage('info', 'data_downloaded');
		}
		else {
			// no key == clipboard
			copyToClipboard( payload );
			$(elem).find('i.mdi').removeClass().addClass([ 'mdi', 'mdi-clipboard-check-outline' ]);
			app.showMessage('info', 'data_copied');
		}
	}
	
	getJobDataDisplay(json) {
		// format json with syntax highlighting
		var html = '';
		
		if (json && first_key(json)) {
			html += '<div class="box_code_viewer">';
			html += '<pre><code class="hljs">' + app.highlightAuto( JSON.stringify(json, null, "\t") ) + '</code></pre>';
			html += '</div>';
		}
		else {
			html += `<div class="box_code_none">${config.ui.labels.no_job_data_parens}</div>`;
		}
		
		return html;
	}
	
	goEditWorkflow() {
		// jump over to editing workflow (scroll it too)
		Nav.go(`#Workflows?sub=edit&id=${this.job.event}&scroll=bottom`);
	}
	
	setupActiveWorkflow() {
		// setup workflow and augment with active job tracking scaffolds
		this.setupWorkflow();
		
		if (!this.job.final) {
			// setup active job trackers for each node
			var $cont = this.wfGetContainer();
			$cont.find('.wf_node.wf_event').each( function() {
				$(this).append(
					'<div class="wf_active_bar">' + 
						'<div class="wf_active_widget wf_jobs" style="display:none"></div>' + 
						'<div class="wf_active_widget wf_suspended" style="display:none"></div>' + 
						'<div class="wf_active_widget wf_queued" style="display:none"></div>' + 
						'<div class="clear"></div>' + 
					'</div>'
				);
			} );
		}
	}
	
	renderWorkflowJobs() {
		// render table showing all workflow sub-jobs, and also update workflow preview
		// called on load and when jobs changed
		var self = this;
		var workflow = this.job.workflow;
		var html = '';
		var num_sus = 0;
		var $cont = this.wfGetContainer();
		var completed_stubs = [];
		
		// active jobs on top
		var rows = Object.values(app.activeJobs).filter( function(job) {
			return job.workflow && (job.workflow.job == self.job.id);
		} );
		
		// add active controllers
		find_objects( workflow.nodes, { type: 'controller' } ).forEach( function(node) {
			var state = workflow.state[ node.id ];
			if (state && state.started) {
				var stub = { type: 'controller', node, state };
				if (state.active) rows.push(stub);
				else if (state.completed || state.error) {
					stub.completed = state.started; // for table sorting
					completed_stubs.push(stub);
				}
			}
		} );
		
		// sort by start date descending
		rows.sort( function(a, b) {
			return (a.started < b.started) ? 1 : -1;
		} );
		
		// completed jobs on bottom, sorted
		for (var node_id in workflow.jobs) {
			var node = find_object( workflow.nodes, { id: node_id } );
			if (!node) continue; // sanity
			
			var event = node.data.event ? find_object(app.events, { id: node.data.event }) : null;
			
			workflow.jobs[node_id].forEach( function(job) {
				var stub = { ...job, state: 'complete', final: true, workflow: { node: node_id, job: self.job.id } };
				if (event) {
					stub.event = node.data.event;
					stub.category = event.category;
					stub.type = event.type;
					stub.plabel = node.data.label;
				}
				else {
					stub.type = 'adhoc';
					stub.category = node.data.category;
					stub.plugin = node.data.plugin;
					stub.plabel = node.data.label;
					stub.picon = node.data.icon;
				}
				completed_stubs.push(stub);
			} );
		} // foreach node
		
		// sort by completed, ascending
		sort_by( completed_stubs, 'completed', { dir: 1, type: 'number' } );
		
		// all together now
		rows = rows.concat( completed_stubs );
		
		// save rows for flashing
		this.wfJobRows = rows;
		
		var grid_args = {
			id: 't_job_workflow_jobs',
			rows: rows,
			class: 'data_grid wf_active_grid',
		};
		
		// sanity chop (while job is in progress)
		if (!this.job.final && (rows.length > config.items_per_page)) {
			var chopped = rows.length - config.items_per_page;
			rows.splice( config.items_per_page );
			var hidden_label = config.ui.labels[chopped == 1 ? 'workflow_job_hidden_one' : 'workflow_job_hidden_many'];
			grid_args.below = `<ul class="grid_row_more"><div style="grid-column: 1 / -1;">${substitute(hidden_label, { count: commify(chopped) })}</div></ul>`;
		}
		
		html += this.getBasicGrid( grid_args, function(job, idx) {
			var actions = [];
			var tds = [];
			
			if (job.category) {
				var category = find_object( app.categories, { id: job.category } );
				if (category && category.color) tds.className = 'clr_' + category.color;
			}
			
			if (job.type == 'controller') {
				// special row for controllers
				return self.getWorkflowControllerJobRow(job);
			}
			else if (!job.final) {
				// job in progress
				if (app.hasPrivilege('abort_jobs')) {
					actions.push('<button class="link danger" onClick="$P().doAbortWorkflowJob(\'' + job.id + '\')"><b>' + config.ui.links.abort_job + '</b></button>');
				}
				if (job.suspended && app.hasPrivilege('run_jobs')) {
					actions = []; // replace abort with resume
					actions.push('<button class="link" onClick="$P().doResumeJob(\'' + job.id + '\')"><b>' + config.ui.links.resume_job + '</b></button>');
				}
				
				tds = [
					'<b>' + self.getNiceJob(job, true) + '</b>',
					// self.getNiceJobSource(job),
					// self.getShortDateTime( job.started ),
					self.getNiceJobEvent(job, true),
					self.getNiceCategory(job.category, true),
					'<div id="d_wf_jt_server_' + job.id + '">' + self.getNiceServer(job.server, true) + '</div>',
					'<div id="d_wf_jt_state_' + job.id + '">' + self.getNiceJobState(job) + '</div>',
					'<div id="d_wf_jt_elapsed_' + job.id + '">' + self.getNiceJobElapsedTime(job, false) + '</div>',
					'<div id="d_wf_jt_progress_' + job.id + '">' + self.getNiceJobProgressBar(job) + '</div>',
					// '<div id="d_wf_jt_remaining_' + job.id + '">' + self.getNiceJobRemainingTime(job, false) + '</div>',
					actions.join(' | ') || config.ui.labels.not_available
				];
				
				if (job.suspended) {
					tds.className = 'suspended';
					num_sus++;
				}
			}
			else {
				// job complete
				if (job.deleted) {
					var args = self.getJobResultArgs(job);
					job.icon = 'trash-can-outline';
					tds = [
						self.getNiceJob(job, false),
						self.getNiceJobEvent(job, false),
						self.getNiceCategory(job.category, false),
						self.getNiceServer(job.server, false),
						config.ui.labels.deleted_parens,
						self.getNiceJobElapsedTime(job, false),
						'(' + args.text + ')',
						config.ui.labels.deleted_parens
					];
					tds.className = 'disabled';
				}
				else tds = [
					'<b>' + self.getNiceJob(job, true) + '</b>',
					self.getNiceJobEvent(job, true),
					self.getNiceCategory(job.category, true),
					self.getNiceServer(job.server, true),
					self.getNiceJobState(job),
					self.getNiceJobElapsedTime(job, false),
					self.getNiceJobResult(job),
					`<a href="#Job?id=${job.id}"><b>${config.ui.links.view_details}</b></a>`
				];
			}
			
			var node_id = job.workflow.node;
			var $elem = $cont.find(`#d_wfn_${node_id}`);
			if ($elem.hasClass('selected') && !tds.className) tds.className = 'highlight';
			
			return tds;
		} );
		
		this.div.find('#d_job_wf_jobs > .box_content').html(html);
		
		// set classes on workflow nodes to indicate status
		this.decorateWorkflowNodes();
		
		// we have to fetch queued job information separately
		if (!this.job.final) this.getWorkflowQueueSummaryDebounce();
		
		// show orange notification if sus level has increased
		if (!this.lastSuspendedCount) this.lastSuspendedCount = 0;
		if (!this.job.final && (num_sus > this.lastSuspendedCount)) {
			this.lastSuspendedCount = num_sus;
			if (!$('div.toast.suspended').length) app.showMessage('suspended', 'workflow_jobs_suspended');
		}
	}
	
	getNiceNodeElapsedTime(state, abbrev, no_secondary) {
		// render nice elapsed time display
		var now = Math.floor( state.completed || app.epoch );
		var elapsed = Math.max( 0, now - Math.floor(state.started) ) || 0;
		var icon = state.completed ? 'clock-check-outline' : 'progress-clock';
		return '<i class="mdi mdi-' + icon + '">&nbsp;</i>' + get_text_from_seconds( elapsed, abbrev, no_secondary );
	}
	
	getControllerProgress(stub) {
		// calculate progress of controller node
		var { node, state } = stub;
		var amount = 0;
		
		switch (node.data.controller) {
			case 'wait':
				amount = Math.min(1, Math.max(0, (app.epoch - state.started) / (node.data.wait || 1) ) );
			break;
			
			default:
				amount = (state.count || 0) / (state.max || 1);
			break;
		}
		
		return amount;
	}
	
	getWorkflowControllerJobRow(stub) {
		// get job-compatible table row for controller node
		// 'Job/Node ID', 'Event/Plugin', 'Category', 'Server', 'State', 'Elapsed', 'Progress/Result', 'Actions'
		var { node, state } = stub;
		var def = find_object( config.ui.menus.workflow_controller_type_menu, { id: node.data.controller } );
		
		var nice_progress = '';
		if (state.active) nice_progress = '<div id="d_wf_jt_progress_' + node.id + '">' + this.getNiceProgressBar(this.getControllerProgress(stub), '', true) + '</div>';
		else if (state.error) nice_progress = '<span class="color_label red nowrap"><i class="mdi mdi-alert-decagram"></i>' + config.ui.labels.job_results.error + '</span>';
		else if (state.skip) nice_progress = '<span class="color_label orange nowrap"><i class="mdi mdi-clock-fast"></i>' + config.ui.labels.status_skipped + '</span>';
		else nice_progress = '<span class="color_label blue nowrap"><i class="mdi mdi-check-circle"></i>' + config.ui.labels.job_states.complete + '</span>';
		
		var nice_action = '-';
		if (state.active && (node.data?.controller == 'wait')) {
			nice_action = `<button class="link danger" onClick="$P().doSkipWaitController('${node.id}')"><b>${config.ui.links.skip_delay}</b></button>`;
		}
		
		return [
			`<span class="nowrap"><i class="mdi mdi-cube-outline"></i><b>${node.id}</b></span>`,
			`<span class="nowrap"><i class="mdi mdi-${def.icon}"></i>${def.title}</span>`,
			config.ui.labels.controller_parens,
			'-',
			state.active ? `<span class="nowrap"><i class="mdi mdi-motion-play-outline"></i>${config.ui.labels.job_states.active}</span>` : `<span class="nowrap"><i class="mdi mdi-check-circle-outline"></i>${config.ui.labels.job_states.complete}</span>`,
			'<div id="d_wf_jt_elapsed_' + node.id + '">' + this.getNiceNodeElapsedTime(state, false) + '</div>',
			nice_progress,
			nice_action
		];
	}
	
	doSkipWaitController(node_id) {
		// show dialog to skip wait controller delay
		var self = this;
		var job = this.job;
		if (!job || job.final || !job.workflow || !job.workflow.nodes) return; // sanity
		
		var node = find_object( job.workflow.nodes, { id: node_id } );
		if (!node) return; // sanity
		if (node.type !== 'controller') return; // sanity
		if (node.data?.controller !== 'wait') return; // sanity
		
		var title = 'skip_wait_controller';
		var btn = ['clock-fast', config.ui.buttons.skip_delay];
		var html = substitute(config.ui.messages.skip_wait_controller_confirm, { node: encode_entities(node_id) });
		
		Dialog.confirmDanger( title, html, btn, function(result) {
			if (!result) return;
			app.clearError();
			Dialog.showProgress( 1.0, 'skip_job_delay' );
			
			app.api.post( 'app/job_skip_delay', { id: job.id, node: node_id }, function(resp) {
				Dialog.hideProgress();
				app.showMessage('success', 'wait_controller_skipped');
			} ); // api.post
		} ); // confirm
	}
	
	doAbortWorkflowJob(id) {
		// Abort a sub-job from the parent workflow's jobs table.
		Dialog.confirmDanger( 'abort_job', substitute(config.ui.messages.abort_workflow_job_confirm, { job: encode_entities(id) }), ['alert-decagram', config.ui.buttons.abort], function(result) {
			if (!result) return;
			app.clearError();
			Dialog.showProgress( 1.0, 'abort_job' );
			
			app.api.post( 'app/abort_job', { id: id }, function(resp) {
				Dialog.hideProgress();
				app.showMessage('success', 'job_aborted');
			} ); // api.post
		} ); // confirm
	}
	
	decorateWorkflowNodes() {
		// after rendering the table, assign css classes to workflow nodes, etc.
		var self = this;
		var workflow = this.job.workflow;
		var $cont = this.wfGetContainer();
		
		var wf_jobs = Object.values(app.activeJobs).filter( function(job) {
			return job.workflow && job.workflow.job && (job.workflow.job == self.job.id);
		} );
		
		workflow.nodes.forEach( function(node) {
			var state = workflow.state[node.id] || {};
			var $elem = $cont.find(`#d_wfn_${node.id}`);
			
			if (node.type.match(/^(trigger|controller|action)$/)) {
				// these node types have simple state props we can key off of
				$elem.toggleClass('wf_active', !!state.active);
				$elem.toggleClass('wf_completed', !!state.completed);
				$elem.toggleClass('wf_error', !!state.error);
				$elem.toggleClass('disabled', !state.active && !state.completed && !state.error);
			}
			else if (node.type.match(/^(event|job)$/)) {
				// event and job types are more complex
				var num_jobs = 0;
				var num_sus = 0;
				var num_completed = 0;
				var num_success = 0;
				var replayed = !!node.data.replay;
				
				wf_jobs.forEach( function(job) {
					if (job.workflow.node == node.id) {
						if (job.state == 'active') num_jobs++;
						else if (job.suspended) num_sus++;
					}
				} );
				
				if (num_sus) {
					// one or more jobs suspended for node
					$elem.find('> .wf_active_bar > .wf_active_widget.wf_suspended').show().html( `<i class="mdi mdi-motion-pause-outline"></i><span>${commify(num_sus)}</span>` );
					$elem.toggleClass('wf_suspended', true);
				}
				else {
					// no sus jobs, hide bar widget
					$elem.find('> .wf_active_bar > .wf_active_widget.wf_suspended').hide().html('');
					$elem.toggleClass('wf_suspended', false);
				}
				
				if (num_jobs) {
					// one or more jobs active for node
					$elem.find('> .wf_active_bar > .wf_active_widget.wf_jobs').show().html( `<i class="mdi mdi-run-fast"></i><span>${commify(num_jobs)}</span>` );
					$elem.toggleClass('wf_active', true);
					$elem.toggleClass('wf_completed', false );
					$elem.toggleClass('wf_error', false );
				}
				else {
					// no active jobs, hide bar widget
					$elem.find('> .wf_active_bar > .wf_active_widget.wf_jobs').hide().html('');
					$elem.toggleClass('wf_active', false);
					
					// if 1+ jobs completed, set node class accordingly
					(workflow.jobs[node.id] || []).forEach( function(stub) {
						if (stub.retried) return; // skip decoration logic for retries
						num_completed++;
						if (!stub.code) num_success++;
					} );
					
					$elem.toggleClass('wf_replayed', !!(num_completed && (num_success == num_completed) && replayed) );
					$elem.toggleClass('wf_completed', !!(num_completed && (num_success == num_completed) && !replayed) );
					$elem.toggleClass('wf_error', !!(num_completed && (num_success < num_completed)) );
				}
				
				$elem.toggleClass('disabled', !num_jobs && !num_completed && !num_sus);
				
				// decorate limits too
				find_objects( workflow.connections, { source: node.id } ).forEach( function(conn) {
					var dest = find_object( workflow.nodes, { id: conn.dest } );
					if (dest.type != 'limit') return;
					$cont.find(`#d_wfn_${dest.id}`).toggleClass('disabled', !num_jobs && !num_completed);
				} );
				
				// handle clicks
				$elem.attr({ role: 'group', tabindex: '0' }).off('pointerdown keypress').on( 'pointerdown keypress', function(event) {
					var native = event.originalEvent;
					if ('button' in native) {
						// pointer event
						if (native.button !== 0) return; // only capture left-clicks
					}
					else {
						// keypress event
						if ((native.key !== 'Enter') && (native.key !== ' ')) return; // only capture enter/space
					}
					
					event.stopPropagation();
					event.preventDefault();
					
					var $grid_rows = self.div.find('#d_job_wf_jobs > .box_content .data_grid > ul.grid_row');
					
					if ($elem.hasClass('selected')) {
						// de-highlight all rows
						$grid_rows.removeClass('highlight');
						$elem.removeClass('selected');
					}
					else {
						// deselect all event elems
						$cont.find('div.wf_node.selected').removeClass('selected');
						
						// flash all related jobs in job table
						var first_row = -1;
						self.wfJobRows.forEach( function(row, idx) {
							// if (!row.workflow || !row.workflow.node || (row.workflow.node != node.id)) return;
							var is_ours = !!(row.workflow && row.workflow.node && (row.workflow.node == node.id));
							if (is_ours) first_row = idx;
							$grid_rows.eq(idx).toggleClass( 'highlight', is_ours );
						} );
						$elem.addClass('selected');
						
						// scroll first highlighted row into view
						if (first_row > -1) try {
							$grid_rows.eq(first_row).find('div')[0].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
						} catch(e) {;}
					}
				}); // pointerdown
				
				$elem.off('dblclick').on( 'dblclick', function(event) {
					// double-click event node == jump to first job
					var job = self.wfJobRows.find( function(row) {
						return row.workflow && row.workflow.node && (row.workflow.node == node.id) && !row.deleted;
					} );
					if (job) Nav.go( '#Job?id=' + job.id );
				}); // dblclick (nodes)
				
			} // event or job
			
			if (node.type == 'controller') {
				$elem.attr({ role: 'group', tabindex: '0' }).off('pointerdown keypress').on( 'pointerdown keypress', function(event) {
					var native = event.originalEvent;
					if ('button' in native) {
						// pointer event
						if (native.button !== 0) return; // only capture left-clicks
					}
					else {
						// keypress event
						if ((native.key !== 'Enter') && (native.key !== ' ')) return; // only capture enter/space
					}
					
					event.stopPropagation();
					event.preventDefault();
					
					var $grid_rows = self.div.find('#d_job_wf_jobs > .box_content .data_grid > ul.grid_row');
					
					if ($elem.hasClass('selected')) {
						// de-highlight all rows
						$grid_rows.removeClass('highlight');
						$elem.removeClass('selected');
					}
					else {
						// deselect all event elems
						$cont.find('div.wf_node.selected').removeClass('selected');
						
						// flash all related items in job table
						var first_row = -1;
						self.wfJobRows.forEach( function(row, idx) {
							var is_ours = !!(row.node && (row.node.id == node.id));
							if (is_ours) first_row = idx;
							$grid_rows.eq(idx).toggleClass( 'highlight', is_ours );
						} );
						$elem.addClass('selected');
						
						// scroll first highlighted row into view
						if (first_row > -1) try {
							$grid_rows.eq(first_row).find('div')[0].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
						} catch(e) {;}
					}
				}); // pointerdown
			} // controller
		} ); // foreach node
		
		workflow.connections.forEach( function(conn) {
			if (!conn.condition) return;
			var state = workflow.state[conn.id] || {};
			var $elem = $cont.find(`#d_wft_${conn.id}`);
			$elem.toggleClass('disabled', !state.completed);
		} ); // foreach conn
	}
	
	deselectAll() {
		// deselect all wf event nodes, called on background click
		var $cont = this.wfGetContainer();
		$cont.find('div.wf_node.selected').removeClass('selected');
		this.div.find('#d_job_wf_jobs > .box_content .data_grid > ul.grid_row').removeClass('highlight');
	}
	
	getWorkflowQueueSummary() {
		// fetch summary of queued job counts per node
		var self = this;
		if (!self.active || !self.job || self.job.final) return; // sanity checks
		
		var workflow = this.job.workflow;
		var $cont = this.wfGetContainer();
		if (!workflow || !workflow.nodes || !$cont.length) return; // more sanity checks
		
		if (this.wjsInProgress) return; // only allow one of these in flight at a time
		this.wjsInProgress = true;
		
		app.api.get( 'app/get_workflow_job_summary', { 'workflow.job': this.job.id, state: 'queued' }, function(resp) {
			self.wjsInProgress = false;
			if (!self.active || !resp || !resp.nodes || !self.job || self.job.final) return; // even more sanity checks
			
			workflow.nodes.filter( function(node) { return !!node.type.match(/^(event|job)$/); } ).forEach( function(node) {
				var $div = $cont.find(`#d_wfn_${node.id} > .wf_active_bar > .wf_active_widget.wf_queued`);
				if (!$div.length) return; // sanity
				var count = resp.nodes[node.id] || 0;
				
				if (count) $div.show().html( `<i class="mdi mdi-tray-full"></i><span>${commify(count)}</span>` );
				else $div.hide().html('');
			} );
		}, 
		function() {
			// suppress error
			self.wjsInProgress = false;
		}); // api.get
	}
	
	updateWorkflowJobs() {
		// update live jobs in table without redrawing entire table
		// called on status update (every 1s)
		var self = this;
		var div = this.div;
		var workflow = this.job.workflow;
		var $cont = this.wfGetContainer();
		
		var rows = Object.values(app.activeJobs).filter( function(job) {
			return job.workflow && (job.workflow.job == self.job.id);
		} );
		
		rows.forEach( function(job) {
			div.find('#d_wf_jt_state_' + job.id).html( self.getNiceJobState(job) );
			div.find('#d_wf_jt_server_' + job.id).html( self.getNiceServer(job.server, true) );
			div.find('#d_wf_jt_elapsed_' + job.id).html( self.getNiceJobElapsedTime(job, false) );
			// div.find('#d_wf_jt_remaining_' + job.id).html( self.getNiceJobRemainingTime(job, false) );
			
			// update progress bar without redrawing it (so animation doesn't jitter)
			self.updateJobProgressBar(job, '#d_wf_jt_progress_' + job.id + ' > div.progress_bar_container');
		} ); // foreach job
		
		// now handle active controller nodes
		find_objects( workflow.nodes, { type: 'controller' } ).forEach( function(node) {
			var state = workflow.state[ node.id ];
			if (state && state.started) {
				div.find('#d_wf_jt_elapsed_' + node.id).html( self.getNiceNodeElapsedTime(state, false) );
				self.updateProgressBar(self.getControllerProgress({ node, state }), '#d_wf_jt_progress_' + node.id + ' > div.progress_bar_container');
			}
		} );
		
		// we need to decorate every tick, because sub-job state changes can alter things!
		this.decorateWorkflowNodes();
	}
	
	renderJobTags() {
		// render job tags in banner at top
		var self = this;
		var nice_tags = (this.job.tags || [])
			.filter( function(tag) { return !tag.match(/^_/); } ) // filter out system tags
			.map( function(tag) { return self.getNiceTag(tag, '#Search?tags=' + tag); } )
			.join(' ');
		
		this.div.find('#d_job_banner_tags').html(nice_tags);
	}
	
	do_update_tags(elem) {
		// update tags for job
		var self = this;
		var job = this.job;
		if (!app.requirePrivilege('tag_jobs')) return;
		
		// separate system tags from user tags
		var system_tags = (job.tags || []).filter( function(tag) { return !!tag.match(/^_/); } );
		var user_tags = (job.tags || []).filter( function(tag) { return !tag.match(/^_/); } );
		
		MultiSelect.popupQuickMenu({
			elem: elem,
			title: config.ui.titles.update_job_tags,
			items: app.tags.map( function(tag) { return { ...tag, icon: tag.icon || 'tag-outline' }; } ),
			values: user_tags,
			
			callback: function(values) {
				app.clearError();
				var new_tags = values.concat(system_tags);
				
				Dialog.showProgress( 1.0, 'save_job_tags' );
				
				app.api.post( 'app/manage_job_tags', { id: job.id, tags: new_tags }, function(resp) {
					Dialog.hideProgress();
				} ); // api.post
			} // callback
		}); // popupQuickMenu
	}
	
	renderJobLimits() {
		// render details on triggered job limits
		var self = this;
		var job = this.job;
		if (!this.active) return; // sanity
		
		// we're only interested in limits that actually triggered
		var limits = this.limits = (job.limits || []).filter( function(limit) { return !!(limit.date && !limit.hidden); } );
		
		// decorate limits with idx, for linking
		limits.forEach( function(limit, idx) { limit.idx = idx; } );
		
		if (!limits.length) {
			$('#d_job_limits').hide();
			return;
		}
		
		var html = '';
		
		var grid_args = {
			id: 't_job_limits',
			rows: limits,
			class: 'data_grid limit_grid'
		};
		
		html += this.getBasicGrid( grid_args, function(item, idx) {
			// limit: { type, amount, duration, tags, users, email, web_hook, text, abort, code, date, elapsed_ms, msg }
			var limit_def = find_object( config.ui.menus.limit_type_menu, { id: item.type } );
			
			var link = '';
			if (item.loc) link = `Nav.go('${item.loc}')`;
			else if (item.description || item.details) link = `$P().viewJobLimitDetails(${idx})`;
			
			var view_details = config.ui.labels.not_available;
			if (link) view_details = '<button class="link" onClick="' + link + '">' + config.ui.links.view_details + '</button>';
			
			return [
				'<button class="link nowrap" onClick="' + link + '"><b><i class="mdi mdi-' + limit_def.icon + '"></i>' + limit_def.title + '</b></button>',
				self.getNiceLimitSource(item.source || 'event'),
				item.msg,
				self.getRelativeDateTime(item.date, true),
				// '<i class="mdi mdi-clock-check-outline">&nbsp;</i>' + get_text_from_ms_round( Math.floor(item.elapsed_ms), true),
				item.code ? self.getNiceActionResult(item) : `<span class="nowrap"><i class="mdi mdi-check-circle-outline"></i>${config.ui.labels.result_ok}</span>`,
				'<b>' + view_details + '</b>'
			];
		}); // grid
		
		$('#d_job_limits > div.box_content').html( html );
		$('#d_job_limits').show();
	}
	
	getJobDetailSource(source) {
		// The detail dialogs show source labels without icons.
		var labels = config.ui.labels.action_sources;
		return Object.hasOwn(labels, source) ? labels[source] : encode_entities(ucfirst(source));
	}
	
	viewJobLimitDetails(idx) {
		// popup dialog to show limit results
		var self = this;
		var limit = this.limits[idx];
		var limit_def = find_object( config.ui.menus.limit_type_menu, { id: limit.type } );
		var details = limit.details || "";
		var nice_date = this.getRelativeDateTime(limit.date).replace(/\&nbsp;<\/i>/g, '</i>');
		
		var labels = config.ui.labels.job_detail_report;
		var header = "";
		header += `- **${labels.limit_type}** ${limit_def.title}\n`;
		header += `- **${labels.source}** ${this.getJobDetailSource(limit.source || 'event')}\n`;
		header += `- **${labels.date_time}** ${nice_date}\n`;
		header += `- **${labels.result}** ${limit.description || config.ui.labels.result_ok}\n`;
		// header += `\n`;
		
		details = header + details;
		
		var title = substitute(config.ui.titles.job_limit_details, { type: limit_def.title });
		if (limit.code) title = '<span style="color:var(--red);">' + title + '</span>';
		
		this.viewMarkdownAuto( title, details.trim() );
	}
	
	renderJobActions() {
		// render details on executed job actions
		var self = this;
		var job = this.job;
		var workflow = this.job.workflow;
		if (!this.active) return; // sanity
		
		// we're only interested in actions that actually fired (and aren't hidden)
		var actions = this.actions = (job.actions || []).filter( function(action) { return !!(action.date && !action.hidden); } );
		
		// for workflows, include all sub-job actions as well
		if (workflow && workflow.state && workflow.nodes) {
			find_objects( workflow.nodes, { type: 'action' } ).forEach( function(node) {
				var state = workflow.state[node.id];
				if (!state || !state.date) return;
				state.source = 'workflow';
				actions.push( state );
			} );
		}
		
		// sort actions by date ascending
		sort_by( actions, 'date', { type: 'number', dir: 1 } );
		
		// decorate actions with idx, for linking
		actions.forEach( function(action, idx) { action.idx = idx; } );
		
		if (!actions.length) {
			$('#d_job_actions').hide();
			return;
		}
		
		var html = '';
		
		var grid_args = {
			id: 't_job_actions_run',
			rows: actions,
			class: 'data_grid action_grid'
		};
		
		html += this.getBasicGrid( grid_args, function(item, idx) {
			var date = self.getRelativeDateTime(item.date, true);
			var elapsed = '<i class="mdi mdi-clock-check-outline">&nbsp;</i>' + get_text_from_ms_round( Math.floor(item.elapsed_ms), true);
			var result = self.getNiceActionResult(item);
			
			// Show the error and its labels as text. Rejected action options may still be malformed.
			if (item.code === 'api') {
				var condition = self.getJobActionCondition(item.condition);
				var source = (typeof(item.source) == 'string') && item.source;
				return [
					condition ? encode_entities(condition.title) : config.ui.labels.not_available,
					config.ui.labels.invalid_job_action,
					source ? self.getJobDetailSource(source) : config.ui.labels.not_available,
					item.description ? encode_entities(item.description) : config.ui.labels.invalid_job_action,
					date,
					elapsed,
					result,
					config.ui.labels.not_available
				];
			}
			
			var disp = self.getJobActionDisplayArgs(item, true); // condition, type, text, desc, icon
			
			var link = '';
			if (item.loc) link = `Nav.go('${item.loc}')`;
			else if (item.description || item.details) link = `$P().viewJobActionDetails(${idx})`;
			
			var view_details = config.ui.labels.not_available;
			if (link) view_details = '<button class="link" onClick="' + link + '">' + config.ui.links.view_details + '</button>';
			
			return [
				'<button class="link nowrap" onClick="' + link + '"><b><i class="mdi mdi-' + disp.condition.icon + '"></i>' + disp.condition.title + '</b></button>',
				'<i class="mdi mdi-' + disp.icon + '">&nbsp;</i>' + disp.type,
				self.getNiceActionSource(item.source || 'event') + ((item.count > 1) ? ` (x${commify(item.count)})` : ''),
				disp.desc,
				date,
				elapsed,
				result,
				'<b>' + view_details + '</b>'
			];
		}); // grid
		
		$('#d_job_actions > div.box_content').html( html );
		$('#d_job_actions').show();
	}
	
	viewJobActionDetails(idx) {
		// popup dialog to show action results
		var self = this;
		var action = this.actions[idx];
		if (!action || (action.code === 'api')) return; // validation errors are shown inline
		
		var disp = self.getJobActionDisplayArgs(action); // condition, type, text, desc, icon
		var details = action.details || "";
		var nice_date = this.getRelativeDateTime(action.date, true).replace(/\&nbsp;<\/i>/g, '</i>');
		
		var labels = config.ui.labels.job_detail_report;
		var header = "";
		header += `- **${labels.action_type}** ${disp.type}\n`;
		header += `- **${labels.description}** ${disp.desc}\n`;
		header += `- **${labels.condition}** ${disp.condition.title}\n`;
		header += `- **${labels.source}** ${this.getJobDetailSource(action.source || 'event')}\n`;
		if (action.id) header += `- **${labels.node_id}** \`${action.id}\`\n`;
		if (action.count && (action.count > 1)) header += `- **${labels.invocations}** \`${commify(action.count)}\`\n`;
		header += `- **${labels.date_time}** ${nice_date}\n`;
		header += `- **${labels.result}** ${action.description || config.ui.labels.result_ok}\n`;
		
		// if details starts with its own list, join it properly to our header list
		if (!details.match(/^\s*\-\s+/)) header += `\n`;
		
		details = header + details;
		
		if (action.count && (action.count > 1)) {
			details = details.trim() + "\n\n" + substitute(config.ui.messages.job_latest_action_invocation, { count: commify(action.count) });
		}
		
		var title = substitute(config.ui.titles.job_action_details, { type: disp.type });
		if (action.code) title = '<span style="color:var(--red);">' + title + '</span>';
		
		this.viewMarkdownAuto( title, details.trim() );
	}
	
	getJobAlerts() {
		// get info on alerts that happened during job's life
		var self = this;
		var job = this.job;
		
		var opts = {
			query: 'jobs:' + job.id,
			offset: 0,
			limit: config.alt_items_per_page, // no pagination, so this is just a sanity limit
			sort_by: '_id',
			sort_dir: -1,
			ttl: 1
		};
		
		app.api.get( 'app/search_alerts', opts, function(resp) {
			self.alerts = resp.rows || [];
			self.renderJobAlerts();
		});
	}
	
	renderJobAlerts() {
		// render details on job alerts
		var self = this;
		if (!this.active) return; // sanity
		
		if (!this.alerts || !this.alerts.length) {
			$('#d_job_alerts').hide();
			return;
		}
		
		var alerts = this.alerts;
		var html = '';
		
		var grid_args = {
			id: 't_job_alerts',
			rows: alerts,
			class: 'data_grid alert_grid'
		};
		
		html += this.getBasicGrid( grid_args, function(item, idx) {
			return [
				'<b>' + self.getNiceAlertID(item, true) + '</b>',
				self.getNiceAlert(item.alert, true),
				encode_entities(item.message),
				self.getNiceServer(item.server, true),
				self.getNiceAlertStatus(item),
				self.getRelativeDateTime(item.date),
				self.getNiceAlertElapsedTime(item, true, true)
			];
		}); // grid
		
		$('#d_job_alerts > div.box_content').html( html );
		$('#d_job_alerts').show();
	}
	
	getAdditionalJobs() {
		// get info on possible additional jobs launched as a result of the current job completing
		var self = this;
		var job = this.job;
		
		if (!this.active || !this.job) return;
		if (!job.jobs || !job.jobs.length) return;
		if (this.gotAdditionalJobs) return;
		
		var ids = job.jobs.map( function(item) { return item.id; } );
		
		app.api.get( 'app/get_jobs', { ids: ids }, function(resp) {
			if (!self.active) return; // sanity
			
			var jobs = resp.jobs || [];
			var labels = config.ui.labels;
			var html = '';
			
			// set flag if all jobs are settled, to prevent additional API requests
			self.gotAdditionalJobs = jobs.every( item => !!item.final );
			
			var grid_args = {
				id: 't_job_additional',
				rows: jobs,
				class: 'data_grid job_additional'
			};
			
			html += self.getBasicGrid( grid_args, function(item, idx) {
				if (item.err) return [
					labels.job_deleted,
					labels.not_available, labels.not_available, labels.not_available,
					labels.not_available, labels.not_available, labels.not_available
				];
				
				var reason = job.jobs[idx].reason;
				var reasons = labels.job_additional_reasons;
				var nice_reason = Object.hasOwn(reasons, reason) ? reasons[reason] : encode_entities(ucfirst(reason));
				var tds = [
					'<b>' + self.getNiceJob(item, true) + '</b>',
					nice_reason,
					self.getNiceJobEvent(item, true),
					self.getNiceCategory(item.category, true),
					self.getNicePlugin(item.plugin, true),
					self.getNiceServer(item.server, true),
					self.getNiceJobResult(item)
					// '<a href="#Job?id=' + item.id + '"><b>Details</b></a>'
				];
				
				if (item.category) {
					var category = find_object( app.categories, { id: item.category } );
					if (category && category.color) tds.className = 'clr_' + category.color;
				}
				
				return tds;
			}); // grid
			
			$('#d_job_add_jobs > div.box_content').html( html );
		} ); // api.get
	}
	
	getJobSnapshots() {
		// get info on snapshots that were snapped during job's life
		var self = this;
		var job = this.job;
		
		var opts = {
			query: 'jobs:' + job.id,
			offset: 0,
			limit: config.alt_items_per_page, // no pagination, so this is just a sanity limit
			sort_by: '_id',
			sort_dir: -1,
			ttl: 1
		};
		
		app.api.get( 'app/search_snapshots', opts, function(resp) {
			self.snapshots = resp.rows || [];
			self.renderJobSnapshots();
		});
	}
	
	renderJobSnapshots() {
		// render details on job snapshots
		var self = this;
		
		// make sure page is still active (API may be slow)
		if (!this.active) return;
		
		if (!this.snapshots || !this.snapshots.length) {
			$('#d_job_snapshots').hide();
			return;
		}
		
		var snapshots = this.snapshots;
		var html = '';
		
		var grid_args = {
			id: 't_job_snapshots',
			rows: snapshots,
			class: 'data_grid snapshot_grid'
		};
		
		html += this.getBasicGrid( grid_args, function(item, idx) {
			if (!item.data) item.data = {}; // sanity
			if (!item.data.memory) item.data.memory = {}; // sanity
			
			return [
				'<b>' + self.getNiceSnapshotID(item, true) + '</b>',
				self.getNiceSnapshotSource(item),
				self.getNiceServer(item.server || '', true),
				get_text_from_seconds(item.data.uptime_sec || 0, true, true),
				item.data.load.map( function(value) { return short_float(value); } ).join(', '),
				get_text_from_bytes(item.data.memory.available || 0),
				self.getRelativeDateTime(item.date)
			];
		}); // grid
		
		$('#d_job_snapshots > div.box_content').html( html );
		$('#d_job_snapshots').show();
	}
	
	updateUserContent() {
		// render user table and/or html sections
		var job = this.job;
		this.updateUserSections();
		
		// don't bash the dom
		if (job.redraw == this.redraw) return;
		this.redraw = job.redraw;
		
		// custom job status
		if (!job.final) this.div.find('#d_live_status').html( job.status ? strip_html(job.status) : config.ui.titles.job_in_progress );
		
		// simple 2D data table
		if (job.table && job.table.header && job.table.rows && Array.isArray(job.table.rows)) {
			var $box = this.div.find('#d_job_user_table');
			$box.show();
			
			$box.find('div.box_title > span').html( job.table.title ? encode_entities(job.table.title) : config.ui.titles.custom_table );
			
			var html = '';
			html += this.getBasicTable({
				id: 't_job_custom_output',
				attribs: { class: 'data_table' },
				compact: true,
				cols: job.table.header.map( encode_entities ),
				rows: job.table.rows.map( function(row) {
					return row.map( encode_entities );
				} ),
				data_type: 'item',
				callback: function(row) { return row; }
			});
			
			if (job.table.caption) html += '<div class="user_caption">' + encode_entities(job.table.caption) + '</div>';
			$box.find('div.box_content').html( html );
		} // table
		
		// custom HTML
		// (this was sanitized on the server)
		if (job.html && job.html.content) {
			var $html = this.div.find('#d_job_user_html');
			$html.show();
			
			$html.find('div.box_title > span').html( job.html.title ? encode_entities(job.html.title) : config.ui.titles.user_content );
			
			var html = '';
			html += job.html.content;
			if (job.html.caption) html += '<div class="user_caption">' + encode_entities(job.html.caption) + '</div>';
			$html.find('div.box_content').html( html );
			
			if (html.match(/\bmarkdown-body\b/)) {
				this.highlightCodeBlocks( $html.find('div.box_content') );
				$html.find('div.box_content').css('font-size', '14px');
			}
		} // html
		
		if (job.perf) this.updateUserPerf();
	}
	
	updateUserSections() {
		// update custom user sections (boxes)
		var job = this.job;
		if (!job.sections || !Array.isArray(job.sections) || !job.sections.length) return;
		
		job.sections.forEach( section => {
			if (!section || !isa_hash(section) || (typeof(section.id) != 'string')) return;
			var dom_id = 'd_user_sect_' + section.id;
			var $box = this.div.find('#' + dom_id);
			if ($box.length && ($box.data('redraw') == section.redraw)) return; // unchanged
			if (section.delete) return $box.remove();
			
			// from this point on, type should be html
			if (section.type != 'html') return;
			
			if (!$box.length) {
				// first time create
				$box = $(`<div></div>`)
					.addClass('box toggle')
					.prop('id', dom_id)
					.data('redraw', section.redraw)
					.html(`<div class="box_title"><i></i><span></span></div><div class="box_content table"></div>`);
				
				this.div.find('#d_job_user_table').before($box);
				this.setupToggleBox($box);
			}
			
			$box.find('> div.box_title > span').html( section.title ? encode_entities(section.title) : config.ui.titles.user_content );
			var $content = $box.find('> div.box_content');
			
			var html = '';
			html += String(section.content); // pre-sanitized on server
			if (section.caption) html += '<div class="user_caption">' + encode_entities(section.caption) + '</div>';
			$content.html( html ); 
			
			if (html.match(/\bmarkdown-body\b/)) {
				this.highlightCodeBlocks( $content );
				$content.css('font-size', '14px');
			}
			
			$box.data('redraw', section.redraw);
		} );
	}
	
	generatePieGradient(metrics) {
		var self = this;
		var total_perf = Object.values(metrics).reduce((acc, cur) => acc + cur, 0);
		var perf_keys = Object.keys(metrics).sort();
		var color_idx = 0;
		var pct = 0;
		var slices = [];
		
		// special case for single slice (entire pie is single color)
		if (perf_keys.length == 1) {
			return this.colors[ color_idx ];
		}
		
		perf_keys.forEach( function(pkey, idx) {
			var value = metrics[pkey];
			pct += ((value / total_perf) * 100);
			var color = self.colors[ color_idx ];
			color_idx = (color_idx + 1) % self.colors.length;
			
			if (idx == 0) {
				slices.push( color + ' ' + Math.round(pct) + '%' );
			}
			else if (idx == perf_keys.length - 1) {
				slices.push( color + ' 0' );
			}
			else {
				slices.push( color + ' 0 ' + Math.round(pct) + '%' );
			}
		});
		
		return 'conic-gradient(' + slices.join(',') + ')';
	}
	
	updateUserPerf() {
		// render user perf metrics into simple bar chart
		var self = this;
		var job = this.job;
		var $perf = this.div.find('#d_job_user_perf');
		var pscale = 1;
		var perf = deep_copy_object(job.perf);
		var counters = {};
		var metrics = {};
		var html = '';
		
		if (typeof(perf) == 'string') perf = parse_query_string( perf.replace(/\;/g, '&') );
		if (perf.scale) { pscale = perf.scale; delete perf.scale; }
		if (perf.counters) counters = perf.counters;
		if (perf.perf) perf = perf.perf;
		
		// keep c_ counters out of metrics, and omit total
		for (var key in perf) {
			if (key.match(/^c_(.+)$/)) {
				counters[ RegExp.$1 ] = perf[key];
			}
			else if (!key.match(/^(t|total)$/)) {
				metrics[key] = perf[key];
			}
		}
		
		var max_height = 150;
		var max_perf = (Math.max.apply( Math, Object.values(metrics) ) || 1) / pscale;
		var total_perf = Object.values(metrics).reduce((acc, cur) => acc + cur, 0) / pscale;
		var perf_keys = Object.keys(metrics).sort();
		var color_idx = 0;
		
		if (perf_keys.length) {
			var formats = get_display_unit_formats();
			var percent_format = new Intl.NumberFormat(formats.locale, {
				style: 'percent',
				numberingSystem: formats.numberingSystem,
				useGrouping: false
			});
			
			html += '<div class="job_perf_container" style="grid-template-columns:repeat(' + Math.floor(perf_keys.length + 1) + ',1fr);">';
					
			// pie chart on left
			html += '<div class="job_perf_pie" style="background:' + this.generatePieGradient(metrics) + ';"></div>';
			
			perf_keys.forEach( function(pkey) {
				var value = metrics[pkey] / pscale;
				var height = Math.floor( (value / max_perf) * max_height ) || 1;
				var color = self.colors[ color_idx ];
				color_idx = (color_idx + 1) % self.colors.length;
				
				var nice_value = '';
				if (value < 1.0) nice_value = format_display_unit(short_float(value * 1000), 'millisecond', 'short', formats);
				else if (value < 60) nice_value = format_display_unit(short_float(value), 'second', 'short', formats);
				else nice_value = get_text_from_seconds(value, true, true);
				
				var pct = Math.round( (value / total_perf) * 100 );
				var nice_pct = (height > 12) ? percent_format.format(pct / 100) : '';
				
				html += '<div class="job_perf_unit">';
					html += '<div class="job_perf_value">' + nice_value + '</div>';
					html += '<div class="job_perf_bar" style="height:' + height + 'px; line-height:' + height + 'px; background-color:' + color + ';">' + nice_pct + '</div>';
					html += '<div class="job_perf_label">' + encode_entities(pkey) + '</div>';
				html += '</div>';
			} );
			
			html += '</div>';
			$perf.show().find('div.box_content').html( html );
		} // perf_keys
		
		if (num_keys(counters)) {
			var $counters = this.div.find('#d_job_user_counters');
			html = '';
			
			max_perf = Math.max.apply( Math, Object.values(counters) ) || 1;
			perf_keys = Object.keys(counters).sort();
			
			// html += '<div style="height:25px"></div>';
			html += '<div class="job_perf_container" style="grid-template-columns:repeat(' + perf_keys.length + ',1fr);">';
			
			perf_keys.forEach( function(pkey) {
				var value = counters[pkey];
				var height = Math.floor( (value / max_perf) * max_height ) || 1;
				var color = self.colors[ color_idx ];
				color_idx = (color_idx + 1) % self.colors.length;
				
				html += '<div class="job_perf_unit">';
					html += '<div class="job_perf_value">' + self.commify(value) + '</div>';
					html += '<div class="job_perf_bar" style="height:' + height + 'px; background-color:' + color + ';"></div>';
					html += '<div class="job_perf_label">' + encode_entities(pkey) + '</div>';
				html += '</div>';
			});
			
			html += '</div>';
			$counters.show().find('div.box_content').html( html );
		} // counters
	}
	
	getCompletedJobLog() {
		// fetch completed log file
		var self = this;
		var job = this.job;
		var $cont = this.div.find('#d_live_job_log');
		
		if (!job.final) return; // sanity
		if (this.live) return; // more sanity
		if (this.isWorkflow) return; // workflows have no job log
		
		if (!job.log_file_size) {
			$cont.html('<div class="log_message">' + config.ui.messages.job_output_empty_parens + '</div>');
			return;
		}
		
		var max_disp_bytes = get_bytes_from_text( config.max_job_output || '5 MB' );
		if (job.log_file_size > max_disp_bytes) {
			$cont.html(`<div class="log_message">${substitute(config.ui.messages.job_output_over_limit_parens, { size: get_text_from_bytes(max_disp_bytes) })}</div>`);
			return;
		}
		
		if (job.output) {
			// job log is included inline
			$cont.html('');
			this.logSpool = job.output.trimEnd().split(/\n/);
			this.spoolNextLogChunk();
			return;
		}
		
		$cont.html( '<div class="loading_container"><div class="loading"></div></div>' );
		
		var url = app.base_api_url + "/app/get_job_log?id=" + job.id;
		var opts = {};
		Debug.trace('api', "Fetching job log: " + url);
		
		window.fetch( url, opts )
			.then( function(res) {
				if (!res.ok) throw new Error("HTTP " + res.status + " " + res.statusText);
				if (res.status == 204) throw "IGNORE";
				return res.text();
			} )
			.then(function(text) {
				// use setTimeout to avoid insanity with the stupid fetch promise
				setTimeout( function() {
					if (!self.active) return; // sanity
					$cont.html('');
					
					if (text.length) {
						// render it progressively as to not hang the browser
						self.logSpool = text.trimEnd().split(/\n/);
						self.spoolNextLogChunk();
					}
					else $cont.html('<div class="log_message">' + config.ui.messages.job_output_empty_parens + '</div>');
					
				}, 1 );
			} )
			.catch( function(err) {
				if (err == "IGNORE") Debug.trace('api', "Got HTTP 204, will wait for log_uploaded event");
				else app.doError( err.message || err );
			} );
	}
	
	spoolNextLogChunk() {
		// spool chunk of completed log into DIV, then RAF for next
		// (this is so we don't hang the main thread trying to render MBs of log data with ansi_to_html in the mix)
		var self = this;
		var $cont = this.div.find('#d_live_job_log');
		if (!$cont.length) return; // user may have navigated away from page
		
		var chunk = this.logSpool.splice(0, 256); // render 256 lines at a time
		$cont.append( chunk.map( function(line) { return '<p>' + (self.converter.ansi_to_html(line) || ' ') + '</p>'; } ).join("\n") );
		
		if (this.logSpool.length) requestAnimationFrame( this.spoolNextLogChunk.bind(this) );
		else delete this.logSpool;
	}
	
	getEmptyLogMessageHTML() {
		// get custom empty log message for job state
		var html = '';
		
		if (this.job.suspended) {
			return substitute(config.ui.messages.job_output_state, { state: this.getNiceJobState(this.job) });
		}
		
		switch (this.job.state) {
			case 'queued':
			case 'start_delay':
			case 'retry_delay':
				html = substitute(config.ui.messages.job_output_state, { state: this.getNiceJobState(this.job) });
			break;
			
			default:
				html = config.ui.messages.waiting_for_job_output;
			break;
		} // switch state
		
		return html;
	}
	
	setupLiveJobLog() {
		// kickstart the log stream
		var self = this;
		if (this.isWorkflow) return; // workflows do not have a job log
		
		if (this.emptyLogAttempts >= 3) return;
		this.emptyLogAttempts++;
		
		app.api.get( 'app/tail_live_job_log', { id: this.job.id }, function(resp) {
			if (!self.active || !self.job) return; // sanity
			
			var text = resp.text;
			
			if (text.match(/\S/)) {
				self.appendLiveJobLog(text);
			}
			else if (!self.emptyLogMessage) {
				self.div.find('#d_live_job_log').append( '<div class="inline_page_message">' + self.getEmptyLogMessageHTML() + '</div>' );
				self.emptyLogMessage = true;
			}
			
			// set flag so live log updates can now come through
			self.liveLogReady = true;
		});
	}
	
	appendLiveJobLog(text) {
		// append text to live server log, and possibly pin-scroll to the bottom
		var self = this;
		if (this.isWorkflow) return; // workflows do not have a job log
		
		var $cont = this.div.find('#d_live_job_log');
		var scroll_y = $cont.scrollTop();
		var scroll_max = Math.max(0, $cont.prop('scrollHeight') - $cont.height());
		var need_scroll = ((scroll_max - scroll_y) <= 10);
		
		if (this.emptyLogMessage) {
			$cont.find('div.inline_page_message').remove();
			// $cont.addClass('active');
			this.emptyLogMessage = false;
		}
		
		var html = this.converter.ansi_to_html(text);
		var lines = html.replace(/\n$/, '').split(/\n/).slice(-1000);
		var full_replace = false;
		
		if (lines.length == 1000) { $cont.html(''); full_replace = true; }
		$cont.append( lines.map( function(line) { return '<p>' + (line || ' ') + '</p>'; } ).join("\n") );
		
		// only keep latest 1K chunks
		if (!full_replace) {
			var $children = $cont.children();
			if ($children.length > 1000) {
				$children.slice( 0, $children.length - 1000 ).remove();
			}
		}
		
		if (need_scroll) $cont.scrollTop( $cont.prop('scrollHeight') );
	}
	
	formatMetaRow(row) {
		// convert meta log row into table columns
		var tds = [];
		var classes = [];
		var nice_timestamp = this.getRelativeDateTime(row.epoch, true);
		
		var nice_server = '-';
		if (row.server) {
			if (row.server.match(/^\w+$/)) nice_server = this.getNiceServer(row.server);
			else nice_server = this.getNiceMaster( row.server.replace(/^m\:/, '') );
		}
		else if (row.username) {
			nice_server = this.getNiceUser(row.username);
		}
		
		// Format each span once so expressions can contain braces and job IDs.
		var nice_msg = encode_entities(row.msg).replace(/`(.+?)`|\{(.+?)\}|(#\w+)/g, function(match, inline, legacy, id) {
			return '<code>' + (inline || legacy || id) + '</code>';
		});
		
		if (row.class && String(row.class).match(/^[\w\s\-]+$/)) classes.push(row.class);
		else if (nice_msg.startsWith(config.ui.messages.job_meta_warning_prefix)) classes.push('warning');
		
		if (this.isWorkflow) {
			var nice_node_id = '-';
			var nice_node_type = '-';
			
			if (row.node) {
				nice_node_id = '#' + row.node;
				var node = find_object( this.job.workflow.nodes, { id: row.node } );
				if (node) nice_node_type = this.getNiceWorkflowNodeType(node);
			}
			tds = [
				nice_timestamp,
				nice_server,
				'<span class="monospace">' + nice_node_id + '</span>',
				nice_node_type,
				'<span class="wrap meta_log_msg">' + nice_msg + '</span>'
			];
		} // workflow
		else {
			tds = [
				nice_timestamp,
				nice_server,
				'<span class="wrap meta_log_msg">' + nice_msg + '</span>'
			];
		}
		
		tds.className = classes.join(' ');
		return tds;
	}
	
	getMetaLog() {
		// get HTML for job meta log (will append in real-time)
		var self = this;
		var job = this.job;
		var activity = job.activity || [];
		var html = '';
		
		var grid_opts = {
			id: this.isWorkflow ? 't_workflow_meta_log' : 't_job_meta_log',
			rows: activity,
			class: this.isWorkflow ? 'data_grid wf_meta_grid' : 'data_grid job_meta_grid',
			hide_pagination: true
		};
		
		html += this.getBasicGrid( grid_opts, function(row, idx) {
			return self.formatMetaRow(row);
		});
		
		// save row count to compare on live updates
		this.metaRowCount = activity.length;
		
		return html;
	}
	
	updateLiveMetaLog() {
		// compare latest meta to what we have rendered, append as needed
		var self = this;
		var job = this.job;
		var activity = job.activity || [];
		if (activity.length <= this.metaRowCount) return;
		
		var $table = this.div.find('#d_job_meta div.data_grid');
		activity.slice(this.metaRowCount).forEach( function(row) {
			var tds = self.formatMetaRow(row);
			$table.append( '<ul class="grid_row ' + (tds.className || '') + '"><div>' + tds.join('</div><div>') + '</div></ul>' );
		} );
		
		this.metaRowCount = activity.length;
	}
	
	appendLiveMetaLog(row) {
		// append single row to meta log, after dupe check
		var job = this.job;
		
		if (!job.activity) job.activity = [];
		var activity = job.activity;
		if (find_object(activity, { id: row.id } )) return; // dupe row
		
		activity.push(row);
		this.metaRowCount = activity.length;
		
		var $table = this.div.find('#d_job_meta div.data_grid');
		var tds = this.formatMetaRow(row);
		$table.append( '<ul class="grid_row ' + (tds.className || '') + '"><div>' + tds.join('</div><div>') + '</div></ul>' );
	}
	
	updateLiveJobProgress() {
		// update job progress bar
		var job = this.job;
		var bwidth = this.header_bar_width;
		var $prog_cont = $('#d_live_progress_bar_cont');
		var $prog_bar = $prog_cont.find('.progress_bar_inner');
		var $prog_pct = $prog_cont.find('.progress_bar_label');
		
		if (!job.progress || (job.progress == 1.0)) {
			// indeterminate
			if (!$prog_cont.hasClass('indeterminate')) {
				$prog_cont.addClass('indeterminate');
				$prog_bar.css('width', '' + bwidth + 'px');
				$prog_pct.html('');
			}
		}
		else if ((job.progress > 0) && (job.progress < 1.0)) {
			if ($prog_cont.hasClass('indeterminate')) {
				$prog_bar.css('width', '0px').get(0).offsetWidth; // skip animation
				$prog_cont.removeClass('indeterminate');
			}
			var cx = Math.floor( job.progress * bwidth );
			$prog_bar.css('width', '' + cx + 'px');
			$prog_pct.html( pct(job.progress, 1.0, true) );
		}
	}
	
	updateLiveJobStats(state_changed) {
		// update progress and other indicators while job is live
		var job = this.job;
		
		this.updateLiveJobProgress();
		
		this.div.find('#s_live_elapsed').html( this.getNiceJobElapsedTime(job) );
		this.div.find('#s_live_remain').html( this.getNiceJobRemainingTime(job) );
		
		this.div.find('#d_live_cpu').html( '<i class="mdi mdi-chip">&nbsp;</i>' + this.getNiceJobAvgCPU(job) );
		this.div.find('#d_live_mem').html( '<i class="mdi mdi-memory">&nbsp;</i>' + this.getNiceJobAvgMem(job) );
		
		if (state_changed) {
			// job state has changed, or redraw token changed, so update some more items
			// (trying to avoid redrawing these every second for no reason)
			this.div.find('#d_live_state').html( this.getNiceJobState(job) );
			this.div.find('#d_live_server').html( this.getNiceServer(job.server, true) );
		}
	}
	
	getChartLayers(timeline, pkey, chart) {
		// get chart layers for CPU, Mem, Disk or Net graph
		var self = this;
		var pids = {};
		var color_keys = { cpu:0, memRss:1, disk:2, net:3 };
		if (!timeline || !timeline.length) return [];
		
		if (chart._procLayers) {
			// layers for each proc
			timeline.forEach( function(item) {
				var x = Math.floor(item.epoch);
				
				for (var pid in item.procs) {
					var proc = item.procs[pid];
					
					if (!(pid in pids)) pids[pid] = { title: self.getNiceProcessText(proc) + ' (' + pid + ')', data: [], _first: x };
					pids[pid].data.push({ x, y: proc[pkey] || 0 });
				}
			} );
			
			var sorted = sort_by( Object.values(pids), '_first', { type: 'number', dir: 1 } );
			return sorted;
		}
		else {
			// flat mode, single layer
			var layer = { title: config.ui.labels.chart_layers_total, data: [], color: this.colors[ color_keys[pkey] ], fill: 0.5 };
			
			timeline.forEach( function(item) {
				var x = Math.floor(item.epoch);
				var y = 0;
				
				for (var pid in item.procs) {
					var proc = item.procs[pid];
					y += (proc[pkey] || 0);
				}
				
				layer.data.push({ x, y });
			} );
			
			return [layer];
		}
	}
	
	setupCharts() {
		// pixl-charts go!
		var self = this;
		var job = this.job;
		var timelines = job.timelines;
		var tline = (job.final && (job.elapsed > 300)) ? 'minute' : 'second';
		this.charts = {};
		
		if (this.isWorkflow) return;
		
		// if (!timelines.second || !timelines.second.length) {
		// 	this.div.find('#d_job_graphs').hide();
		// 	return;
		// }
		
		if (!timelines.minute) timelines.minute = [];
		if (!timelines.second) timelines.second = [];
		
		// if job is complete, pad second timeline with fake entries to show full job time range
		if (job.final && job.pid && job.started && job.completed && timelines.second.length) {
			var job_start = Math.floor( job.started );
			var first_sec = timelines.second[0];
			
			if ((Math.floor(first_sec.epoch) > job_start) && first_sec.procs && first_sec.procs[job.pid]) {
				var job_proc = deep_copy_object( first_sec.procs[job.pid] );
				job_proc.cpu = 0;
				job_proc.memRss = 0;
				job_proc.net = 0;
				// deliberately not zeroing out disk, because it's a delta
				
				var epoch = Math.floor(first_sec.epoch);
				while (epoch > job_start) {
					epoch--;
					var item = { epoch, procs: {} };
					item.procs[ job.pid ] = deep_copy_object(job_proc);
					timelines.second.unshift(item);
				}
			}
			
			var job_end = Math.floor( job.completed );
			var last_sec = timelines.second[ timelines.second.length - 1 ];
			
			if ((Math.floor(last_sec.epoch) < job_end) && last_sec.procs && last_sec.procs[job.pid]) {
				var job_proc = deep_copy_object( last_sec.procs[job.pid] );
				job_proc.cpu = 0;
				job_proc.memRss = 0;
				job_proc.net = 0;
				// deliberately not zeroing out disk, because it's a delta
				
				var epoch = Math.floor(last_sec.epoch);
				while (epoch < job_end) {
					epoch++;
					var item = { epoch, procs: {} };
					item.procs[ job.pid ] = deep_copy_object(job_proc);
					timelines.second.push(item);
				}
			}
		}
		
		this.charts.cpu = this.createChart({
			"canvas": '#c_live_cpu',
			"title": config.ui.titles.job_cpu_usage_pct,
			"dataType": "float",
			"dataSuffix": "%",
			"fill": false,
			"legend": !!app.getPref('job_chart_layers_cpu'),
			
			"_timeline": tline,
			"_procKey": "cpu",
			"_procLayers": !!app.getPref('job_chart_layers_cpu')
		});
		this.charts.cpu.addLayers( this.getChartLayers(timelines[tline], 'cpu', this.charts.cpu) );
		
		this.charts.mem = this.createChart({
			"canvas": '#c_live_mem',
			"title": config.ui.titles.job_memory_usage,
			"dataType": "bytes",
			"dataSuffix": "",
			"fill": false,
			"legend": !!app.getPref('job_chart_layers_mem'),
			
			"_timeline": tline,
			"_procKey": "memRss",
			"_procLayers": !!app.getPref('job_chart_layers_mem')
		});
		this.charts.mem.addLayers( this.getChartLayers(timelines[tline], 'memRss', this.charts.mem) );
		
		this.charts.disk = this.createChart({
			"canvas": '#c_live_disk',
			"title": config.ui.titles.job_io_activity,
			"dataType": "bytes",
			"dataSuffix": config.ui.labels.per_second_suffix,
			"fill": false,
			"delta": true,
			"deltaMinValue": 0,
			"divideByDelta": true,
			"legend": !!app.getPref('job_chart_layers_disk'),
			
			"_timeline": tline,
			"_procKey": "disk",
			"_procLayers": !!app.getPref('job_chart_layers_disk')
		});
		this.charts.disk.addLayers( this.getChartLayers(timelines[tline], 'disk', this.charts.disk) );
		
		this.charts.net = this.createChart({
			"canvas": '#c_live_net',
			"title": config.ui.titles.job_network_transfer,
			"dataType": "bytes",
			"dataSuffix": config.ui.labels.per_second_suffix,
			"fill": false,
			"legend": !!app.getPref('job_chart_layers_net'),
			
			"_timeline": tline,
			"_procKey": "net",
			"_procLayers": !!app.getPref('job_chart_layers_net')
		});
		this.charts.net.addLayers( this.getChartLayers(timelines[tline], 'net', this.charts.net) );
		
		var render_chart_overlay = function(key) {
			var toggle_zoom_html = (timelines.minute && timelines.minute.length > 5) ? ('<div class="chart_icon ci_tz" title="' + encode_attrib_entities(config.ui.tooltips.toggle_chart_zoom) + '" onClick="$P().chartToggleZoom(\'' + key + '\')"><i class="mdi mdi-image-search-outline"></i></div>') : '';
			
			$('.pxc_tt_overlay').html(
				'<div class="chart_toolbar ct_' + key + '">' + 
					'<div class="chart_icon ci_tl" title="' + encode_attrib_entities(config.ui.tooltips.toggle_chart_layers) + '" onClick="$P().chartToggleLayers(\'' + key + '\')"><i class="mdi mdi-layers-outline"></i></div>' + 
					toggle_zoom_html + 
					'<div class="chart_icon ci_di" title="' + encode_attrib_entities(config.ui.tooltips.download_image) + '" onClick="$P().chartDownload(\'' + key + '\')"><i class="mdi mdi-cloud-download-outline"></i></div>' + 
					'<div class="chart_icon ci_cl" title="' + encode_attrib_entities(config.ui.tooltips.copy_image_link) + '" onClick="$P().chartCopyLink(\'' + key + '\',this,event)"><i class="mdi mdi-clipboard-pulse-outline"></i></div>' + 
				'</div>' 
			);
		};
		
		this.charts.cpu.on('mouseover', function(event) { render_chart_overlay('cpu'); });
		this.charts.mem.on('mouseover', function(event) { render_chart_overlay('mem'); });
		this.charts.disk.on('mouseover', function(event) { render_chart_overlay('disk'); });
		this.charts.net.on('mouseover', function(event) { render_chart_overlay('net'); });
		
		ChartManager.check();
	}
	
	refreshLiveCharts() {
		// refresh charts for underlying data change
		var self = this;
		var job = this.job;
		var timelines = job.timelines;
		
		if (this.isWorkflow) return;
		
		['cpu', 'mem', 'disk', 'net'].forEach( function(key) {
			var chart = self.charts[key];
			
			chart.layers = [];
			chart.addLayers( self.getChartLayers(timelines[ chart._timeline ], chart._procKey, chart) );
		} );
		
		ChartManager.check();
	}
	
	chartToggleLayers(key) {
		// toggle chart between multi-layer or flat
		var job = this.job;
		var timelines = job.timelines;
		var chart = this.charts[key];
		var pref_key = 'job_chart_layers_' + key;
		
		app.setPref(pref_key, !app.getPref(pref_key));
		if (!app.getPref(pref_key)) app.deletePref(pref_key); // cleanup
		
		chart._procLayers = !!app.getPref(pref_key);
		chart.legend = chart._procLayers;
		
		chart.layers = [];
		chart.addLayers( this.getChartLayers(timelines[ chart._timeline ], chart._procKey, chart) );
		chart.update();
	}
	
	chartToggleZoom(key) {
		// toggle chart between second/minute zoom
		var job = this.job;
		var timelines = job.timelines;
		var chart = this.charts[key];
		
		chart._timeline = (chart._timeline == 'minute') ? 'second' : 'minute';
		chart.layers = [];
		chart.addLayers( this.getChartLayers(timelines[ chart._timeline ], chart._procKey, chart) );
		chart.update();
	}
	
	getProcessTable() {
		// get table for process list
		var self = this;
		var job = this.job;
		var html = '';
		var procs = job.procs;
		var conns = job.conns || [];
		var rows = [];
		
		if (this.isWorkflow) return '';
		
		/* "30835": {
			"pid": 30835,
			"parentPid": 30824,
			"name": "test-plugin.js",
			"cpu": 69,
			"cpuu": 0,
			"cpus": 0,
			"mem": 0.7,
			"priority": 31,
			"memVsz": 409401328,
			"memRss": 239206400,
			"nice": 0,
			"started": 1657514820,
			"state": "running",
			"tty": "ttys001",
			"user": "jhuckaby",
			"command": "test-plugin.js",
			"params": "",
			"path": "node bin"
		} */
		
		// Copy the column array before attaching the per-view heading and snapshot controls.
		var tables = config.ui.pages.Job;
		var cols = [...tables.t_job_processes.cols];
		
		if (this.snapEpoch) {
			// viewing snapshot
			var len = job.timelines.minute.length;
			var idx = find_object_idx( job.timelines.minute, { epoch: this.snapEpoch } );
			var snap = job.timelines.minute[idx];
			procs = snap.procs;
			conns = snap.conns || [];
			
			var nice_date_time = this.formatDate(this.snapEpoch, { 
				year: 'numeric',
				month: 'short',
				day: 'numeric',
				hour: 'numeric',
				minute: '2-digit'
			});
			cols.headerCenter = substitute(config.ui.titles.job_process_snapshot, { time: nice_date_time });
			
			cols.headerRight = '<div class="proc_pagination">';
			// cols.headerRight += '<i class="mdi mdi-chevron-triple-left" onClick="$P().jumpSnapshotDelta(-60)"></i>';
			cols.headerRight += '<i class="mdi mdi-chevron-double-left" onClick="$P().jumpSnapshotDelta(-10)" title="' + encode_attrib_entities(config.ui.tooltips.snapshot_back_ten) + '">&nbsp;</i>';
			cols.headerRight += '<i class="mdi mdi-chevron-left" onClick="$P().jumpSnapshotDelta(-1)" title="' + encode_attrib_entities(config.ui.tooltips.snapshot_back_one) + '">&nbsp;</i>';
			cols.headerRight += '&nbsp;' + substitute(config.ui.labels.position_of_total, { position: commify(idx + 1), total: commify(len) }) + '&nbsp;';
			cols.headerRight += '<i class="mdi mdi-chevron-right" onClick="$P().jumpSnapshotDelta(1)" title="' + encode_attrib_entities(config.ui.tooltips.snapshot_forward_one) + '">&nbsp;</i>';
			cols.headerRight += '<i class="mdi mdi-chevron-double-right" onClick="$P().jumpSnapshotDelta(10)" title="' + encode_attrib_entities(config.ui.tooltips.snapshot_forward_ten) + '">&nbsp;</i>';
			// cols.headerRight += '<i class="mdi mdi-chevron-triple-right" onClick="$P().jumpSnapshotDelta(60)">&nbsp;</i>';
			cols.headerRight += '</div>';
		}
		else if (procs) {
			// real-time view
			cols.headerCenter = config.ui.titles.real_time_view;
			
			if (job.timelines.minute.length) {
				// completed job: default snap to first minute
				cols.headerRight = '<button class="link" onClick="$P().jumpSnapshotDelta(-1)"><i class="mdi mdi-chevron-double-left">&nbsp;</i>' + config.ui.links.snapshots + '</button>';
			}
		}
		else {
			return '<div style="margin:50px; text-align:center; font-style:italic;">' + config.ui.messages.job_no_processes + '</div>';
		}
		
		// sort pids by parent/child relationship
		var root_proc = procs[job.rpid || job.pid];
		if (!root_proc) return '<div style="margin:50px; text-align:center; font-style:italic;">' + config.ui.messages.job_root_process_missing + '</div>';
		
		rows.push( root_proc );
		var add_children = function(parent, indent) {
			find_objects(procs, { parentPid: parent.pid }).forEach( function(proc) {
				proc.indent = indent;
				rows.push( proc );
				add_children( proc, indent + 1 );
			} );
		};
		add_children( root_proc, 1 );
		
		// get basis for proc age
		var ref_time = this.snapEpoch || time_now();
		
		var grid_args = {
			...tables.t_job_processes,
			rows: rows,
			cols: cols,
			class: 'data_grid process_grid'
		};
		
		html += this.getBasicGrid( grid_args, function(proc, idx) {
			var classes = [];
			var indent_px = Math.floor( (proc.indent || 0) * 16 );
			
			var cmd = '<span style="padding-left:' + Math.floor(indent_px - 16) + 'px; font-weight:bold;">';
			if (indent_px) cmd += '<i class="mdi mdi-subdirectory-arrow-right" style="color:var(--icon-color);">&nbsp;</i>';
			// cmd += '<i class="mdi mdi-console-network-outline">&nbsp;</i>';
			// if (proc.path) cmd += proc.path + '/';
			// cmd += proc.command;
			// if (proc.params) cmd += ' ' + proc.params;
			cmd += self.getNiceProcess(proc, true);
			cmd += '</span>';
			
			var tds = [
				cmd,
				proc.user || '-',
				proc.pid,
				proc.parentPid,
				pct( proc.cpu, 100 ),
				get_text_from_bytes( proc.memRss ),
				get_text_from_seconds( Math.max(0, ref_time - proc.started), true, true ),
				self.getNiceMonitoringLabel(proc.state, config.ui.labels.process_states)
			];
			
			if (classes.length) tds.className = classes.join(' ');
			return tds;
		} ); // grid (procs)
		
		// include network conns just below procs
		if (conns.length) {
			var conn_cols = [...tables.t_job_connections.cols];
			conn_cols.headerCenter = '&nbsp;';
			conn_cols.headerRight = '&nbsp;';
			
			html += '<div style="height:20px;"></div>';
			
			var opts = {
				...tables.t_job_connections,
				cols: conn_cols,
				rows: conns,
				class: 'data_grid job_conn_grid'
			};
			
			html += this.getBasicGrid( opts, function(item, idx) {
				var nice_state = self.getNiceConnectionState(item.state);
				var age = item.started ? Math.max(0, ref_time - item.started) : 0;
				var proc = item.pid ? procs[item.pid] : null;
				return [
					'<i class="mdi mdi-network-outline">&nbsp;</i><b>' + nice_state + '</b>',
					item.type.toUpperCase(),
					item.local_addr,
					item.remote_addr,
					proc ? self.getNiceProcess(proc, true) : (item.pid || config.ui.labels.none_parens),
					get_text_from_seconds( age, true, true ),
					get_text_from_bytes( item.bytes || 0 ),
					substitute(config.ui.labels.bytes_per_second, { value: get_text_from_bytes( Math.floor( (item.bytes || 0) / (age || 1) ) ) })
				];
			}); // grid (conns)
		}
		
		return html;
	}
	
	showProcessInfo(pid) {
		// pop dialog with process details
		var self = this;
		var labels = config.ui.labels.process_details;
		var job = this.job;
		var html = '';
		var procs = job.procs;
		
		if (this.snapEpoch) {
			// viewing snapshot
			var idx = find_object_idx( job.timelines.minute, { epoch: this.snapEpoch } );
			var snap = job.timelines.minute[idx];
			procs = snap.procs;
		}
		
		var proc = procs[pid];
		if (!proc) return app.doError('job_process_not_found', { pid: encode_entities(String(pid)) });
		
		var cmd = '';
		if (proc.path) cmd += proc.path + '/';
		cmd += proc.command;
		if (proc.params) cmd += ' ' + proc.params;
		
		html += '<div class="dialog_box_content maximize" style="width:600px; max-height:75vh; overflow-x:hidden; overflow-y:auto;">';
		
		// command
		html += '<div class="summary_grid single" style="margin-top:10px; margin-bottom:20px;">';
			html += '<div>';
				html += '<div class="info_label">' + labels.command + '</div>';
				html += '<div class="info_value overflow" style="word-break:break-word;">' + encode_entities(cmd) + '</div>';
			html += '</div>';
		html += '</div>';
		
		// grid
		html += '<div class="summary_grid triple">';
		
		// pid
		html += '<div>';
			html += '<div class="info_label">' + labels.process_id + '</div>';
			html += '<div class="info_value">' + proc.pid + '</div>';
		html += '</div>';
		
		// parent pid
		html += '<div>';
			html += '<div class="info_label">' + labels.parent_pid + '</div>';
			html += '<div class="info_value">' + proc.parentPid + '</div>';
		html += '</div>';
		
		// user
		html += '<div>';
			html += '<div class="info_label">' + labels.user + '</div>';
			html += '<div class="info_value">' + (proc.user || config.ui.labels.not_available) + '</div>';
		html += '</div>';
		
		// group
		html += '<div>';
			html += '<div class="info_label">' + labels.group + '</div>';
			html += '<div class="info_value">' + (proc.group || config.ui.labels.not_available) + '</div>';
		html += '</div>';
		
		// cpu
		html += '<div>';
			html += '<div class="info_label">' + labels.cpu + '</div>';
			html += '<div class="info_value">' + short_float(proc.cpu || 0) + '%</div>';
		html += '</div>';
		
		// mem (%)
		html += '<div>';
			html += '<div class="info_label">' + labels.memory + '</div>';
			html += '<div class="info_value">' + short_float(proc.mem || 0) + '%</div>';
		html += '</div>';
		
		// memVsz (virtual)
		html += '<div>';
			html += '<div class="info_label">' + labels.virtual_memory + '</div>';
			html += '<div class="info_value">' + get_text_from_bytes(proc.memVsz || 0) + '</div>';
		html += '</div>';
		
		// memRss (resident)
		html += '<div>';
			html += '<div class="info_label">' + labels.resident_memory + '</div>';
			html += '<div class="info_value">' + get_text_from_bytes(proc.memRss || 0) + '</div>';
		html += '</div>';
		
		// started (age)
		html += '<div>';
			html += '<div class="info_label">' + labels.age + '</div>';
			html += '<div class="info_value">' + get_text_from_seconds( proc.age || 0, false, true ) + '</div>';
		html += '</div>';
		
		// state
		html += '<div>';
			html += '<div class="info_label">' + labels.state + '</div>';
			html += '<div class="info_value">' + this.getNiceMonitoringLabel(proc.state, config.ui.labels.process_states) + '</div>';
		html += '</div>';
		
		// tty
		html += '<div>';
			html += '<div class="info_label">' + labels.tty + '</div>';
			html += '<div class="info_value">' + (proc.tty || config.ui.labels.not_available) + '</div>';
		html += '</div>';
		
		// priority
		html += '<div>';
			html += '<div class="info_label">' + labels.priority + '</div>';
			html += '<div class="info_value">' + (proc.priority || config.ui.labels.not_available) + '</div>';
		html += '</div>';
		
		// nice
		html += '<div>';
			html += '<div class="info_label">' + labels.nice + '</div>';
			html += '<div class="info_value">' + (proc.nice || config.ui.labels.not_available) + '</div>';
		html += '</div>';
		
		// threads
		html += '<div>';
			html += '<div class="info_label">' + labels.threads + '</div>';
			html += '<div class="info_value">' + (proc.threads || config.ui.labels.not_available) + '</div>';
		html += '</div>';
		
		// disk
		html += '<div>';
			html += '<div class="info_label">' + labels.total_io + '</div>';
			html += '<div class="info_value">' + get_text_from_bytes(proc.disk || 0) + '</div>';
		html += '</div>';
		
		// conns
		html += '<div>';
			html += '<div class="info_label">' + labels.net_connections + '</div>';
			html += '<div class="info_value">' + commify(proc.conns || 0) + '</div>';
		html += '</div>';
		
		// net
		html += '<div>';
			html += '<div class="info_label">' + labels.net_throughput + '</div>';
			html += '<div class="info_value">' + substitute(config.ui.labels.bytes_per_second, { value: get_text_from_bytes(proc.net || 0) }) + '</div>';
		html += '</div>';
		
		html += '</div>'; // summary_grid
		html += '</div>'; // wrapper
		
		var buttons_html = "";
		// buttons_html += '<div class="button" onClick="$P().copy_unit_results('+idx+')">Copy to Clipboard</div>';
		buttons_html += '<div class="button primary" onClick="Dialog.confirm_click(true)"><i class="mdi mdi-close-circle-outline">&nbsp;</i>' + config.ui.buttons.close + '</div>';
		
		Dialog.showSimpleDialog('process_details', html, buttons_html);
		
		// special mode for key capture
		Dialog.active = 'confirmation';
		Dialog.confirm_callback = function(result) { 
			if (result) Dialog.hide(); 
		};
	}
	
	jumpSnapshotDelta(delta) {
		// jump forward or backward in snapshot time
		var job = this.job;
		var idx = -1;
		var len = job.timelines.minute.length;
		
		// special case: jumping from real-time drops us on the last snap
		if (!this.snapEpoch) {
			idx = len;
			delta = -1;
		}
		else {
			idx = find_object_idx( job.timelines.minute, { epoch: this.snapEpoch } );
		}
		
		// special case: if we're sitting on the very last snapshot in the array
		// and jumping forward, and the job is in progress, switch to real-time
		if ((idx == len - 1) && (delta > 0) && (!job.final)) {
			this.snapEpoch = null;
		}
		else {
			idx += delta;
			if (idx < 0) idx = 0;
			else if (idx >= job.timelines.minute.length) idx = job.timelines.minute.length - 1;
			var snap = job.timelines.minute[idx];
			this.snapEpoch = snap.epoch;
		}
		
		this.div.find('#d_process_table').html( this.getProcessTable() );
	}
	
	updateLiveProcessTable() {
		// update process table if we're live, and it is visible
		if (this.isWorkflow) return;
		var $div = this.div.find('#d_process_table');
		if (!this.snapEpoch && $div.visible(true)) {
			$div.html( this.getProcessTable() );
		}
	}
	
	updateSecondTimeline() {
		// add new row to second timeline
		// called from onStatusUpdate (every 1s)
		var job = this.job;
		var timelines = job.timelines;
		if (!job.updated || !job.procs) return; // sanity
		
		// second
		var last_second = timelines.second.length ? timelines.second[timelines.second.length - 1].epoch : 0;
		if (!last_second || (last_second != job.updated)) {
			timelines.second.push({ epoch: job.updated, procs: job.procs });
			if (timelines.second.length > 300) timelines.second.shift();
		}
	}
	
	updateMinuteTimeline(updates) {
		// special handler for updating minute timeline data
		// comes in from special page data event, every 1m
		var cur_min_epoch = updates.epoch;
		var procs = updates.procs;
		var conns = updates.conns;
		
		var job = this.job;
		var timelines = job.timelines;
		
		if (!timelines.minute.length || (timelines.minute[ timelines.minute.length - 1 ].epoch != cur_min_epoch)) {
			timelines.minute.push({ 
				epoch: cur_min_epoch, 
				procs: procs || {}, 
				conns: conns || [] 
			});
			if (timelines.minute.length > 1440) timelines.minute.shift();
		}
	}
	
	getJobTickets() {
		// load ticket info for display
		var self = this;
		var job = this.job;
		
		if (!job.tickets || !job.tickets.length) {
			this.div.find('#d_job_tickets').hide();
			return;
		}
		
		app.api.get( 'app/get_tickets', { ids: job.tickets }, function(resp) {
			self.tickets = resp.tickets || [];
			self.renderJobTickets();
		});
	}
	
	renderJobTickets() {
		// render tickets in table
		var self = this;
		var tickets = this.tickets;
		var html = '';
		
		if (!tickets.length) {
			this.div.find('#d_job_tickets').hide();
			return;
		}
		
		var grid_args = {
			id: 't_job_tickets',
			rows: tickets,
			class: 'data_grid ticket_grid'
		};
		
		html += this.getBasicGrid( grid_args, function(ticket, idx) {
			var actions = [
				'<button class="link danger" onClick="$P().doRemoveTicket(' + idx + ')"><b>' + config.ui.links.remove + '</b></button>'
			];
			
			// handle deleted tickets (should be rare, as they're cleaned up in background)
			if (ticket.err) return [
				'<div class="monospace">#</div>',
				config.ui.labels.ticket_was_deleted,
				config.ui.labels.not_available, // type
				config.ui.labels.not_available, // status
				config.ui.labels.not_available, // assignees
				config.ui.labels.not_available, // tags
				config.ui.labels.not_available, // created
				'<span class="nowrap">' + actions.join(' | ') + '</span>'
			];
			
			return [
				'<div class="monospace">#' + ticket.num + '</div>',
				self.getNiceTicket(ticket, true),
				self.getNiceTicketType(ticket.type),
				self.getNiceTicketStatus(ticket.status),
				self.getNiceUserList( ticket.assignees, app.isAdmin() ),
				self.getNiceTagList( ticket.tags, false ),
				self.getRelativeDateTime( ticket.created, true ),
				'<span class="nowrap">' + actions.join(' | ') + '</span>'
			];
		});
		
		this.div.find('#d_job_tickets > .box_content').html(html);
		this.div.find('#d_job_tickets').show();
	}
	
	doRemoveTicket(idx) {
		// remove ticket from job
		var self = this;
		var job = this.job;
		var ticket = this.tickets[idx];
		
		Dialog.confirmDanger( 'remove_ticket', substitute(config.ui.messages.remove_job_ticket_confirm, { subject: encode_entities(ticket.subject) }), ['trash-can', config.ui.buttons.remove], function(result) {
			if (!result) return;
			app.clearError();
			Dialog.showProgress( 1.0, 'remove_ticket' );
			
			// remove our ticket id from the job ticket list
			var new_tickets = job.tickets.filter( function(ticket_id) { return ticket_id != ticket.id } );
			
			app.api.post( 'app/manage_job_tickets', { id: job.id, tickets: new_tickets }, function(resp) {
				Dialog.hideProgress();
				app.cacheBust = hires_time_now();
				job.tickets = new_tickets;
				app.showMessage('success', 'ticket_removed');
				self.getJobTickets();
			} ); // api.post
		} ); // confirm
	}
	
	getFileTable() {
		// get table of job files, with download links
		var self = this;
		var job = this.job;
		var html = '';
		
		var files = [];
		if (job.input && job.input.files) files = files.concat( job.input.files.map( function(file) { return { ...file, source: 'input' }; } ) );
		if (job.files) files = files.concat( job.files.map( function(file) { return { ...file, source: 'output' }; } ) );
		
		files = files.filter( function(file) { return !!file.filename; } );
		this.files = files;
		
		html += this.getBasicGrid({ id: 't_job_files', rows: files, class: 'data_grid file_grid' }, function(file, idx) {
			var url = '/' + file.path;
			var classes = [];
			var actions = [
				'<a href="' + url + '" target="_blank"><b>' + config.ui.links.view + '</b></a>',
				'<a href="' + url + '?download=' + encodeURIComponent(file.filename) + '"><b>' + config.ui.links.download + '</b></a>',
			];
			if ((file.source == 'output') || ((file.source == 'input') && !file.bucket && !file.ticket)) {
				actions.push( '<button class="link danger" onClick="$P().do_delete_file(' + idx + ')"><b>' + config.ui.links.delete + '</b></button>' );
			}
			
			var nice_source = '';
			if (file.source == 'input') {
				if (file.bucket) nice_source = self.getNiceBucket(file.bucket, true);
				else if (file.plugin) nice_source = self.getNicePlugin(file.plugin, true);
				else if (file.ticket) nice_source = `<span class="nowrap"><a href="#Tickets?id=${file.ticket}"><i class="mdi mdi-text-box-outline"></i>${config.ui.labels.job_file_sources.ticket}</a></span>`;
				else if (file.magic) nice_source = '<i class="mdi mdi-link-variant">&nbsp;</i>' + config.ui.labels.job_file_sources.magic_link;
				else if (file.username) nice_source = self.getNiceUser(file.username, true);
				else nice_source = '<i class="mdi mdi-file-download-outline">&nbsp;</i>' + config.ui.labels.job_file_sources.input;
			}
			else nice_source = '<i class="mdi mdi-file-upload-outline">&nbsp;</i>' + config.ui.labels.job_file_sources.output;
			
			var tds = [
				'<b>' + self.getNiceFile(file.filename, url) + '</b>',
				// '<span class="monospace">' + file.id + '</span>',
				'<i class="mdi mdi-floppy">&nbsp;</i>' + get_text_from_bytes( file.size || 0 ),
				self.getRelativeDateTime(file.date),
				nice_source,
				self.getNiceJob({ id: file.job || job.id }, self.isWorkflow),
				self.getNiceServer(file.server, true),
				actions.join(' | ')
			];
			
			if (classes.length) tds.className = classes.join(' ');
			return tds;
		} ); // getBasicGrid
		
		return html;
	}
	
	do_delete_file(idx) {
		// delete file from job
		var self = this;
		var job = this.job;
		var file = this.files[idx];
		var filename = basename(file.filename || config.ui.labels.unknown_parens);
		
		Dialog.confirmDanger( 'delete_file', substitute(config.ui.messages.job_file_delete_confirm, { filename: encode_entities(filename) }), ['trash-can', config.ui.buttons.delete_confirm], function(result) {
			if (!result) return;
			app.clearError();
			Dialog.showProgress( 1.0, 'delete_file' );
			
			app.api.post( 'app/delete_job_file', { id: file.job || job.id, path: file.path }, function(resp) {
				Dialog.hideProgress();
				app.showMessage('success', substitute(config.ui.messages.job_file_deleted, { filename: encode_entities(filename) }));
				
				if (!self.active) return; // sanity
				
				switch (file.source) {
					case 'output': delete_object( job.files, { path: file.path } ); break;
					case 'input': delete_object( job.input.files, { path: file.path } ); break;
				}
				
				self.div.find('#d_job_files > .box_content').html( self.getFileTable() );
				self.renderMediaSlideshow();
			} ); // api.post
		} ); // confirm
	}
	
	getPreviewableMedia() {
		// get array of all previewable media in job files (images, audio, video)
		return (this.job.files || []).filter( function(file) {
			return !!String(file.filename).match(/\.(jpe?g|png|webp|gif|avif|jxl|svg|mp4|m4v|webm|mov|mp3|wav|ogg|m4a)$/i);
		} );
	}
	
	renderMediaSlideshow() {
		// render media slideshow of all previewable files
		this.slides = this.getPreviewableMedia();
		this.slideIdx = 0;
		
		if (!this.slides.length) {
			this.div.find('#d_job_media').hide();
			return;
		}
		
		this.renderCurrentSlide();
	}
	
	renderCurrentSlide() {
		// render current image or video slide, with next/prev nav links
		var html = '';
		var slide = this.slides[ this.slideIdx ];
		var len = this.slides.length;
		
		// nav controls
		html += '<div class="data_grid_pagination">';
			html += '<div style="text-align:left"><button class="link ' + ((len == 1) ? 'disabled' : '') + '" onClick="$P().prevSlide()"><i class="mdi mdi-chevron-left"></i>&nbsp;' + config.ui.links.prev + '</button></div>';
			html += `<div style="text-align:center">${substitute(config.ui.labels.job_slide_position, { position: commify(this.slideIdx + 1), total: commify(len) })}</div>`;
			html += '<div style="text-align:right"><button class="link ' + ((len == 1) ? 'disabled' : '') + '" onClick="$P().nextSlide()">' + config.ui.links.next + '&nbsp;<i class="mdi mdi-chevron-right"></i></button></div>';
		html += '</div>';
		
		// main slide view
		html += '<div class="job_slide_container">';
			var url = '/' + slide.path;
			if (slide.filename.match(/\.(mp4|m4v|webm|mov)$/i)) {
				// video
				html += '<video controls preload="metadata" src="' + url + '"></video>';
			}
			else if (slide.filename.match(/\.(mp3|wav|ogg|m4a)$/i)) {
				// audio
				html += '<audio controls preload="metadata" src="' + url + '"></audio>';
			}
			else {
				// image
				html += '<div style="background-image:url(' + url + ')"></div>';
			}
		html += '</div>';
		
		// caption
		html += '<div class="job_slide_caption">' + this.getNiceFile(slide.filename, url) + '</div>';
		
		this.div.find('#d_job_media > .box_content').html(html);
	}
	
	prevSlide() {
		// jump to prev media slide
		if (!this.slides.length) return;
		
		this.slideIdx--;
		if (this.slideIdx < 0) this.slideIdx += this.slides.length;
		
		this.renderCurrentSlide();
	}
	
	nextSlide() {
		// jump to next media slide
		if (!this.slides.length) return;
		
		this.slideIdx++;
		if (this.slideIdx >= this.slides.length) this.slideIdx = 0;
		
		this.renderCurrentSlide();
	}
	
	goServerTerminal() {
		// open server terminal
		var server_id = this.job.server;
		if (!server_id) return app.doError('job_terminal_no_server');
		
		var server = find_object(app.servers, { id: server_id });
		if (!server) return app.doError('terminal_server_offline');
		if (!server.info?.features?.terminal) return app.doError('terminal_live_access_unsupported');
		
		window.open( app.base_api_url + '/app/term?server=' + server_id );
	}
	
	do_delete_job() {
		// delete job and leave page
		var self = this;
		var job = this.job;
		if (!app.requirePrivilege('delete_jobs')) return;
		
		var title = 'delete_job';
		var text = config.ui.messages.job_delete_confirm;
		var btn = ['trash-can', config.ui.buttons.delete_confirm];
		
		if (job.type == 'workflow') {
			title = 'delete_workflow_job';
			text += '<br><br>' + config.ui.messages.job_delete_workflow_note;
			btn = ['trash-can', config.ui.buttons.delete_all_confirm];
		}
		
		Dialog.confirmDanger( title, text, btn, function(result) {
			if (!result) return;
			app.clearError();
			Dialog.showProgress( 1.0, 'delete_job' );
			
			app.api.post( 'app/delete_job', { id: job.id }, function(resp) {
				Dialog.hideProgress();
				app.cacheBust = hires_time_now();
				app.showMessage('success', substitute(config.ui.messages.job_deleted, { id: encode_entities(job.id) }));
				
				if (!self.active) return; // sanity
				
				if (Nav.old_loc && (Nav.old_loc != 'refresh')) Nav.go( Nav.old_loc );
				else if (job.workflow && job.workflow.job) Nav.go('#Job&id=' + job.workflow.job);
				else Nav.go('#Events?sub=view&id=' + job.event);
			} ); // api.post
		} ); // confirm
	}
	
	do_abort_job() {
		// abort current job (page should automatically update via data stream)
		var self = this;
		var job = this.job;
		if (!app.requirePrivilege('abort_jobs')) return;
		
		Dialog.confirmDanger( 'abort_job', substitute(config.ui.messages.abort_job_confirm, { job: encode_entities(job.id) }), ['alert-decagram', config.ui.buttons.abort], function(result) {
			if (!result) return;
			app.clearError();
			Dialog.showProgress( 1.0, 'abort_job' );
			
			app.api.post( 'app/abort_job', { id: job.id }, function(resp) {
				Dialog.hideProgress();
				app.showMessage('success', 'job_aborted');
			} ); // api.post
		} ); // confirm
	}
	
	do_confirm_run_again() {
		// confirm user wants to run job
		var self = this;
		if (!app.requirePrivilege('run_jobs')) return;
		
		if (this.job.workflow && (this.job.type == 'adhoc')) {
			return app.doError('job_rerun_adhoc');
		}
		
		if (this.isWorkflow) return this.do_confirm_run_workflow_again();
		
		var text = config.ui.messages.job_rerun_confirm;
		if (this.job.workflow && this.job.workflow.job) text += '  ' + config.ui.messages.job_rerun_workflow_note;
		
		Dialog.confirm( 'run_job_again', text, ['run-fast', config.ui.buttons.run_now], function(result) {
			if (!result) return;
			self.do_run_again();
		} ); // confirm
	}
	
	do_confirm_run_workflow_again() {
		// show dialog to present user with workflow run options
		var self = this;
		var job = this.job;
		var workflow = this.workflow;
		var title = 'run_workflow_again';
		var btn = ['run-fast', config.ui.buttons.run_now];
		var html = '';
		
		// sanity checks
		if (this.live || !job.final || !workflow || !workflow.nodes) return;
		
		html += `<div class="dialog_intro">${config.ui.intros.workflow_rerun}`;
		if (workflow.job) {
			html += '  ' + config.ui.intros.workflow_rerun_parent_note;
		}
		html += `</div>`;
		html += '<div class="dialog_box_content scroll maximize">';
		
		// replay options
		html += this.getFormRow({
			id: 'd_rja_replay_mode',
			content: this.getFormMenuSingle({
				id: 'fe_rja_replay_mode',
				value: ''
			}),
		});
		
		// custom set
		var node_list = workflow.nodes.filter( node => {
			// only event or job nodes
			if (!node.type.match(/^(event|job)$/)) return false;
			
			// only include nodes that have completed jobs
			if (!workflow.jobs[node.id] || !workflow.jobs[node.id].length) return false;
			
			return true;
		} );
		
		var menu_items = node_list.map( function(node) {
			// convert each node to a suitable menu item shape
			if (node.type == 'event') {
				var event = find_object( app.events, { id: node.data.event } ) || { title: substitute(config.ui.menu_bits.event_id_parens, { id: node.data.event }) };
				return {
					id: node.id,
					title: node.data.label || event.title,
					icon: event.icon || 'file-clock-outline'
				};
			}
			else {
				var plugin = find_object( app.plugins, { id: node.data.plugin } ) || { title: substitute(config.ui.menu_bits.plugin_id_parens, { id: node.data.plugin }) };
				return {
					id: node.id,
					title: node.data.label || plugin.title,
					icon: plugin.icon || 'power-plug-outline'
				};
			}
		} );
		
		html += this.getFormRow({
			id: 'd_rja_custom',
			content: this.getFormMenuMulti({
				id: 'fe_rja_custom',
				options: menu_items,
				values: [],
				'data-hold': 1
				// 'data-shrinkwrap': 1
			}),
		});
		
		html += '</div>';
		
		Dialog.confirm( title, html, btn, function(result) {
			if (!result) return;
			app.clearError();
			
			var new_job = deep_copy_object(job);
			var replay_mode = $('#fe_rja_replay_mode').val();
			
			// always clear all replay flags in case user is re-running a re-run of a re-run
			new_job.workflow.nodes.filter( node => !!node.type.match(/^(event|job)$/) ).forEach( node => {
				node.data.replay = '';
			});
			
			switch (replay_mode) {
				case 'success':
					// replay successful nodes
					new_job.workflow.nodes.filter( node => !!node.type.match(/^(event|job)$/) ).forEach( node => {
						var jobs = workflow.jobs[node.id] || [];
						
						// filter out retries
						jobs = jobs.filter( job => !job.retried );
						
						// if there are multiple jobs for the node, only replay if ALL were successes
						var num_fails = jobs.filter( job => !!job.code ).length;
						
						// set replay to ARRAY of job ids
						if (jobs.length && !num_fails) node.data.replay = jobs.map( job => job.id );
					} );
				break;
				
				case 'custom':
					// replay custom nodes
					var replay_nodes = $('#fe_rja_custom').val();
					
					replay_nodes.forEach( node_id => {
						var node = find_object( new_job.workflow.nodes, { id: node_id } );
						var jobs = workflow.jobs[node.id] || [];
						
						// filter out retries
						jobs = jobs.filter( job => !job.retried );
						
						// set replay to ARRAY of job ids
						if (jobs.length) node.data.replay = jobs.map( job => job.id );
					} );
				break;
			} // switch replay_mode
			
			Dialog.hide();
			self.do_run_again( new_job );
			
		}); // Dialog.confirm
		
		SingleSelect.init( $('#fe_rja_replay_mode') );
		MultiSelect.init( $('#fe_rja_custom') );
		
		$('#fe_rja_replay_mode').on('change', function() {
			$('#d_rja_custom').toggle( $(this).val() == 'custom' );
			Dialog.autoResize();
		});
		
		$('#d_rja_custom').hide();
		Dialog.autoResize();
	}
	
	do_run_again(new_job) {
		// run current job again
		var self = this;
		var job = this.job;
		if (!new_job) new_job = deep_copy_object(job);
		
		// clense new job of previous running context
		for (var key in new_job) {
			if (!key.match(/^(type|event|category|plugin|targets|algo|workflow|input|params|parent|source|username|api_key|icon|label|test|test_conditions|retry_count|tags|now|magic|opts|bubble)$/)) delete new_job[key];
		}
		
		// run_event API expects event ID in "id" prop
		new_job.id = job.event;
		
		// locate original event
		var event = find_object( app.events, { id: job.event } );
		if (!event) return app.doError('job_rerun_event_missing', { id: encode_entities(String(job.event)) });
		
		// copy over base event plugin params in case they changed
		if (!job.params) job.params = {};
		merge_hash_into( new_job.params, event.params || {} );
		
		// we must reset actions and limits to the event versions, as inherited ones are added server-side
		new_job.actions = deep_copy_object( event.actions || [] );
		new_job.limits = deep_copy_object( event.limits || [] );
		
		// remove workflow running context (state, etc.)
		if (new_job.workflow) {
			for (var key in new_job.workflow) {
				if (!key.match(/^(nodes|connections|start)$/)) delete new_job.workflow[key];
			}
			if (!num_keys(new_job.workflow)) delete new_job.workflow;
		}
		
		// remove system tags from new job
		// FUTURE: tags that were added dynamically during the previous job run will be included in the new job
		new_job.tags = (new_job.tags || []).filter( function(tag) { return !tag.match(/^_/); } );
		
		Dialog.showProgress( 1.0, 'launch_job' );
		
		app.api.post( 'app/run_event', new_job, function(resp) {
			Dialog.hideProgress();
			// app.showMessage('success', "The job was started successfully.");
			
			if (!self.active) return; // sanity
			
			// jump immediately to live details page
			Nav.go('Job?id=' + resp.id);
		} );
	}
	
	do_edit_event() {
		// jump over to editing event (or workflow!)
		if (!this.event || !this.event.id) return; // sanity
		
		if (this.workflow) Nav.go('Workflows?sub=edit&id=' + this.event.id);
		else Nav.go('Events?sub=edit&id=' + this.event.id);
	}
	
	do_notify_me() {
		// toggle email notification for current user
		var self = this;
		var job = this.job;
		
		app.clearError();
		app.api.post( 'app/job_toggle_notify_me', { id: job.id }, function(resp) {
			app.showMessage('success', resp.enabled ? 'job_notify_enabled' : 'job_notify_disabled');
			
			var notify_icon = resp.enabled ? 'checkbox-marked-circle-outline' : 'email-outline';
			self.div.find('#btn_job_notify > i').removeClass().addClass('mdi mdi-' + notify_icon);
		} ); // api.post
	}
	
	do_download_job_log() {
		// download raw complete job log (no ANSI decoding)
		var job = this.job;
		window.location = app.base_api_url + '/app/download_job_log?id=' + job.id + '&t=' + this.token;
	}
	
	do_view_job_log() {
		// view raw complete job log (no ANSI decoding)
		var job = this.job;
		window.open( app.base_api_url + '/app/view_job_log?id=' + job.id + '&t=' + this.token );
	}
	
	kill_chart_hover() {
		// remove hover on all charts, for page update (e.g. alerts)
		if (this.charts) {
			for (var key in this.charts) {
				this.charts[key].cancelHover();
			}
		}
		$('.pxc_tt_overlay').remove();
	}
	
	do_download_meta_log() {
		// download meta log as CSV
		var self = this;
		var tables = config.ui.pages.Job;
		var columns = this.isWorkflow ? tables.t_workflow_meta_log.cols : tables.t_job_meta_log.cols;
		var rows = [columns].concat(
			this.job.activity.map( function(row) {
				if (self.isWorkflow) {
					var nice_node_id = '-';
					var nice_node_type = '-';
					
					if (row.node) {
						nice_node_id = '#' + row.node;
						var node = find_object( self.job.workflow.nodes, { id: row.node } );
						if (node) nice_node_type = node.type;
					}
					
					return [
						self.getNiceDateTimeText(row.epoch, true),
						row.server || row.username,
						nice_node_id,
						nice_node_type,
						row.msg
					];
				}
				else {
					return [
						self.getNiceDateTimeText(row.epoch, true),
						row.server || row.username,
						row.msg
					];
				}
			} )
		);
		
		var raw = rows.map( function(row) {
			return '"' + row.map( str => String(str).replace(/\"/g, '""') ).join('","') + '"' + "\n";
		} ).join("\n") + "\n";
		
		var blob = new Blob([raw], { type: "text/csv" });
		
		var link = document.createElement("a");
		link.href = URL.createObjectURL(blob);
		link.download = "xyops-job-meta-log-" + this.job.id + '.csv';
		
		document.body.appendChild(link);
		link.click();
		
		document.body.removeChild(link);
		URL.revokeObjectURL(link.href);
	}
	
	do_view_job_data() {
		// show job json in dialog
		this.viewCodeAuto(config.ui.titles.view_job_data_json, this.getJobJSON());
	}
	
	do_copy_job_data() {
		// copy job json to clipboard
		var code = this.getJobJSON();
		copyToClipboard(code);
		app.showMessage('info', 'job_data_json_copied');
	}
	
	do_download_job_data() {
		// download job json data
		var code = this.getJobJSON();
		var blob = new Blob([code], { type: "application/json" });
		
		var link = document.createElement("a");
		link.href = URL.createObjectURL(blob);
		link.download = "xyops-job-" + this.job.id + '.json';
		
		document.body.appendChild(link);
		link.click();
		
		document.body.removeChild(link);
		URL.revokeObjectURL(link.href);
	}
	
	getJobJSON() {
		// get pretty-printed and pruned job json
		var job = deep_copy_object(this.job);
		
		// delete job.activity;
		delete job.timelines;
		// delete job.table;
		// delete job.html;
		
		(job.actions || []).forEach( function(action) {
			delete action.details;
		} );
		
		return JSON.stringify(job, null, "\t");
	}
	
	onStatusUpdate(data) {
		// hook main app status update (every 1s)
		if (!this.job) return; // sanity
		
		var old_state = this.job.state;
		var old_redraw = this.job.redraw || '';
		var old_actions = this.job.actions || [];
		
		var updates = app.activeJobs[ this.job.id ];
		if (updates) {
			for (var key in updates) this.job[key] = updates[key];
			var state_changed = !!(this.job.state != old_state);
			var redraw_changed = !!(this.job.redraw != old_redraw);
			this.updateLiveJobStats( state_changed || redraw_changed );
			this.updateSecondTimeline();
			this.refreshLiveCharts();
			this.updateLiveProcessTable();
			this.updateUserContent();
			this.updateLiveMetaLog();
			
			// fast-update jobs table for workflows
			if (this.isWorkflow) {
				this.workflow = this.job.workflow; // this is refreshed every time!
				this.updateWorkflowJobs();
			}
			
			// race condition with setting up live log and jobs that immediately print something at startup
			if (this.job.log_file_size && this.emptyLogMessage) this.setupLiveJobLog();
			
			// massage UX with jobs coming out of queue, delay, etc.
			if (!this.isWorkflow && this.emptyLogMessage && !this.job.log_file_size) {
				this.div.find('#d_live_job_log > div.inline_page_message').html( this.getEmptyLogMessageHTML() );
			}
			
			// if actions changed length, redraw
			if (this.job.actions && (this.job.actions.length != old_actions.length)) this.renderJobActions();
		}
		else if ((this.job.state == 'complete') && !this.job.final) {
			Debug.trace('job', "Job has (presumably) completed, refreshing page");
			app.cacheBust = hires_time_now();
			Nav.refresh();
			return;
		}
		
		// special behavior for queued jobs, they are NOT in app.activeJobs client-side, so just wait for it to appear
		if (this.job.state == 'queued') {
			this.updateLiveJobStats(); // basically for elapsed time
			return;
		}
		
		// more expensive updates for jobsChanged
		if (data.jobsChanged) {
			// for workflows, if jobs changed, redraw our special table
			// (This MAY happen after completion as well, as the jobsChanged status update is delayed until the next tick)
			if (this.isWorkflow) this.renderWorkflowJobsDebounce();
			
			// if jobs changed, update suspension status
			if (!this.job.final) this.updateSuspensionStatus();
			
			// additional jobs may have launched post-completion
			if (this.job.final) this.getAdditionalJobsDebounce();
		}
		
	}
	
	onPageUpdate(pcmd, pdata) {
		// receive data packet for this page specifically (i.e. live log append)
		if (!this.job) return;
		
		switch (pcmd) {
			case 'log_append':
				var text = pdata.text;
				if (this.live && this.liveLogReady) this.appendLiveJobLog(text);
			break;
			
			case 'job_completed':
				Debug.trace('job', "Job has completed, refreshing page");
				app.cacheBust = hires_time_now();
				Nav.refresh();
			break;
			
			case 'log_uploaded':
				this.getCompletedJobLog();
			break;
			
			case 'minute_append':
				this.updateMinuteTimeline(pdata);
			break;
			
			case 'job_updated':
				merge_hash_into(this.job, pdata);
				if (this.live) {
					// job is live and was updated, redraw workflow if applicable
					if (this.isWorkflow) {
						this.setupActiveWorkflow();
						this.renderWorkflowJobs();
					}
				}
				else {
					// job completed, redraw tags and meta log
					this.renderJobTags();
					this.updateLiveMetaLog();
				}
			break;
			
			case 'job_progress':
				// job progress was updated
				if (this.live && pdata.progress) {
					this.job.progress = pdata.progress;
					this.updateLiveJobProgress();
				}
			break;
			
			case 'meta_row':
				this.appendLiveMetaLog(pdata);
			break;
			
			case 'limit_triggered':
				app.cacheBust = hires_time_now();
				app.showMessage('warning', pdata.msg);
				this.job.limits = pdata.limits;
				this.renderJobLimits();
				this.getJobSnapshots();
			break;
			
			case 'action_append':
				var action = pdata.action;
				if (!this.job.actions) this.job.actions = [];
				this.job.actions.push( action );
				this.renderJobActions();
			break;
		} // switch
	}
	
	onDataUpdate(key, data) {
		// refresh things as needed
		switch (key) {
			case 'activeAlerts': this.getJobAlerts(); this.kill_chart_hover(); break;
		}
	}
	
	onResize() {
		// called when page is resized
		if (this.isWorkflow && this.wfZoom) this.renderWFConnections();
		if (this.isWorkflow) this.checkLoadWorkflowLog();
	}
	
	onScrollDelay() {
		// called when page is scrolled (250ms debounce)
		if (this.isWorkflow) this.checkLoadWorkflowLog();
	}
	
	onDeactivate() {
		// called when page is deactivated
		delete this.job;
		delete this.event;
		delete this.logSpool;
		delete this.converter;
		delete this.liveLogReady;
		delete this.snapEpoch;
		delete this.emptyLogMessage;
		delete this.emptyLogAttempts;
		delete this.redraw;
		delete this.metaRowCount;
		delete this.live;
		delete this.actions;
		delete this.tickets;
		delete this.workflow;
		delete this.wfScroll;
		delete this.wfZoom;
		delete this.wfSelection;
		delete this.isWorkflow;
		delete this.lastSuspendedCount;
		delete this.limits;
		delete this.snapshots;
		delete this.wfJobRows;
		delete this.slides;
		delete this.slideIdx;
		delete this.files;
		delete this.wjsInProgress;
		delete this.gotAdditionalJobs;
		
		// destroy charts if applicable
		if (this.charts) {
			for (var key in this.charts) {
				this.charts[key].destroy();
			}
			delete this.charts;
		}
		
		$('div.toast.suspended').remove();
		
		this.div.html( '' );
		return true;
	}
	
};
