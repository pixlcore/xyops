// Admin Page -- System Status and Maintenance

// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

Page.System = class System extends Page.PageUtils {
	
	onInit() {
		// called once at page load
	}
	
	onActivate(args) {
		// page activation
		var self = this;
		if (!this.requireLogin(args)) return true;
		if (!this.requireAnyPrivilege('admin')) return true;
		
		if (!args) args = {};
		this.args = args;
		
		app.showSidebar(true);
		app.setHeaderTitle('system_status');
		app.setWindowTitle('system_status');
		
		this.loading();
		
		app.api.get( 'app/admin_stats', {}, function(resp) {
			if (!self.active) return; // sanity
			self.render_system(resp);
		});
		
		return true;
	}
	
	render_system(resp) {
		// render system stats and maint buttons
		var self = this;
		var html = '';
		
		this.data = resp.stats;
		
		html += '<div class="dash_grid">';
		html += '</div>';
		
		// html += '<div id="d_sys_stats"></div>';
		
		// internal jobs
		html += '<div class="box" id="d_sys_jobs">';
			html += '<div class="box_title">';
				html += config.ui.titles.internal_system_jobs;
			html += '</div>';
			html += '<div class="box_content table">';
				// html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// extensions
		html += '<div class="box" id="d_sys_exts">';
			html += '<div class="box_title">';
				html += config.ui.titles.active_extensions;
			html += '</div>';
			html += '<div class="box_content table">';
				// html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// terminals
		html += '<div class="box" id="d_sys_terminals">';
			html += '<div class="box_title">';
				html += config.ui.titles.open_terminals;
			html += '</div>';
			html += '<div class="box_content table">';
				// html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// websockets
		html += '<div class="box" id="d_sys_sockets">';
			html += '<div class="box_title">';
				html += config.ui.titles.connected_users;
			html += '</div>';
			html += '<div class="box_content table">';
				// html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// maint buttons
		html += '<div class="maint_grid">';
		
		// import data
		html += '<div class="maint_unit">';
			html += '<div class="button danger" onClick="$P().prompt_import_data()"><i class="mdi mdi-database-import-outline">&nbsp;</i>' + config.ui.buttons.import_data + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.import_data + '</div>';
		html += '</div>';
		
		// export data
		html += '<div class="maint_unit">';
			html += '<div class="button secondary" onClick="$P().do_export_data()"><i class="mdi mdi-database-export-outline">&nbsp;</i>' + config.ui.buttons.export_data + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.export_data + '</div>';
		html += '</div>';
		
		// delete data
		html += '<div class="maint_unit">';
			html += '<div class="button danger" onClick="$P().do_delete_data()"><i class="mdi mdi-trash-can-outline">&nbsp;</i>' + config.ui.buttons.delete_data + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.delete_data + '</div>';
		html += '</div>';
		
		// nightly maint
		html += '<div class="maint_unit">';
			html += '<div class="button secondary" onClick="$P().do_run_maint()"><i class="mdi mdi-database-clock-outline">&nbsp;</i>' + config.ui.buttons.run_maintenance + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.run_maintenance + '</div>';
		html += '</div>';
		
		// vacuum sqlite
		html += '<div class="maint_unit">';
			html += '<div class="button secondary" onClick="$P().do_optimize_db()"><i class="mdi mdi-database-refresh-outline">&nbsp;</i>' + config.ui.buttons.optimize_database + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.optimize_database + '</div>';
		html += '</div>';
		
		// reset stats
		html += '<div class="maint_unit">';
			html += '<div class="button danger" onClick="$P().do_reset_stats()"><i class="mdi mdi-skip-previous-circle-outline">&nbsp;</i>' + config.ui.buttons.reset_stats + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.reset_stats + '</div>';
		html += '</div>';
		
		// shutdown server
		// html += '<div class="maint_unit">';
		// 	html += '<div class="button danger" onClick="$P().shutdown_master()"><i class="mdi mdi-power">&nbsp;</i>Shutdown Server...</div>';
		// 	html += '<div class="caption">Shutdown the current conductor server (secondary will take over if applicable).</div>';
		// html += '</div>';
		
		// restart server
		// html += '<div class="maint_unit">';
		// 	html += '<div class="button danger" onClick="$P().restart_master()"><i class="mdi mdi-restart">&nbsp;</i>Restart Server...</div>';
		// 	html += '<div class="caption">Restart the current conductor server (secondary will take over).</div>';
		// html += '</div>';
		
		// upgrade satellite
		html += '<div class="maint_unit">';
			html += '<div class="button danger" onClick="$P().do_upgrade_satellite()"><i class="mdi mdi-cloud-upload-outline">&nbsp;</i>' + config.ui.buttons.upgrade_workers + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.upgrade_workers + '</div>';
		html += '</div>';
		
		// upgrade masters
		html += '<div class="maint_unit">';
			html += '<div class="button danger" onClick="$P().do_upgrade_masters()"><i class="mdi mdi-database-arrow-up-outline">&nbsp;</i>' + config.ui.buttons.upgrade_conductors + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.upgrade_conductors + '</div>';
		html += '</div>';
		
		// rotate secret key
		html += '<div class="maint_unit">';
			html += '<div class="button danger" onClick="$P().do_rotate_secret_key()"><i class="mdi mdi-key-wireless">&nbsp;</i>' + config.ui.buttons.rotate_secret_key + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.rotate_secret_key + '</div>';
		html += '</div>';
		
		// send test email
		html += '<div class="maint_unit">';
			html += '<div class="button secondary" onClick="$P().do_send_test_email()"><i class="mdi mdi-email-fast-outline">&nbsp;</i>' + config.ui.buttons.send_test_email + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.send_test_email + '</div>';
		html += '</div>';
		
		// diag report
		html += '<div class="maint_unit">';
			html += '<div class="button secondary" onClick="$P().do_diag_report()"><i class="mdi mdi-microscope">&nbsp;</i>' + config.ui.buttons.diagnostic_report + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.diagnostic_report + '</div>';
		html += '</div>';
		
		// broadcast message
		html += '<div class="maint_unit">';
			html += '<div class="button secondary" onClick="$P().do_broadcast_message()"><i class="mdi mdi-bullhorn">&nbsp;</i>' + config.ui.buttons.broadcast_message + '</div>';
			html += '<div class="caption">' + config.ui.pages.System.maintenance_captions.broadcast_message + '</div>';
		html += '</div>';
		
		html += '</div>'; // maint_grid
		
		this.div.html( html ).buttonize();
		
		this.renderSystemComponents();
		this.renderInternalJobs();
		this.renderWebSockets();
		this.renderTerminals();
		this.renderExtensions();
		// this.addPageDescription();
		
		if (this.args.upgrade_server) {
			history.replaceState( null, '', '#System' );
			this.do_upgrade_satellite([ this.args.upgrade_server ]);
		}
		if (this.args.upgrade_master) {
			history.replaceState( null, '', '#System' );
			this.do_upgrade_masters([ this.args.upgrade_master ]);
		}
	}
	
	renderStat(key, value) {
		// return HTML elements for stat item
		var html = '';
		html += '<div class="stat_row">';
			html += '<div class="stat_key">' + key + ':</div>';
			html += '<div class="stat_value">' + value + '</div>';
		html += '</div>';
		return html;
	}
	
	renderSystemComponents() {
		// render system components (dash units)
		var data = this.data;
		var stats = app.stats;
		var labels = config.ui.pages.System.stat_labels;
		var html = '';
		
		// orch version
		// html += '<div class="dash_unit_box">';
		// 	html += '<div class="dash_unit_value">' + data.version + '</div>';
		// 	html += '<div class="dash_unit_label">xyOps Version</div>';
		// html += '</div>';
		
		// node version
		// html += '<div class="dash_unit_box">';
		// 	html += '<div class="dash_unit_value">' + data.node.version + '</div>';
		// 	html += '<div class="dash_unit_label">Node.js Version</div>';
		// html += '</div>';
		
		// process cpu (or load?)
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + Math.round(stats.cpu) + '%</div>';
			html += '<div class="dash_unit_label">' + labels.process_cpu + '</div>';
		html += '</div>';
		
		// process mem
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + get_text_from_bytes(stats.mem, 1) + '</div>';
			html += '<div class="dash_unit_label">' + labels.process_memory + '</div>';
		html += '</div>';
		
		// sqlite mem (external)
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + get_text_from_bytes(stats.memoryUsage.external || 0, 1) + '</div>';
			html += '<div class="dash_unit_label">' + labels.db_memory + '</div>';
		html += '</div>';
		
		// process uptime
		// var uptime_sec = app.stats.started ? (time_now() - app.stats.started) : 0;
		// html += '<div class="dash_unit_box">';
		// 	html += '<div class="dash_unit_value">' + get_text_from_seconds_round(uptime_sec, true) + '</div>';
		// 	html += '<div class="dash_unit_label">Uptime</div>';
		// html += '</div>';
		
		// storage cache mem
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + (data.cache ? get_text_from_bytes(data.cache.bytes, 1) : config.ui.labels.not_available) + '</div>';
			html += '<div class="dash_unit_label">' + labels.cache_memory + '</div>';
		html += '</div>';
		
		// storage cache objects
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + (data.cache ? this.getNiceDashNumber(data.cache.count) : config.ui.labels.not_available) + '</div>';
			html += '<div class="dash_unit_label">' + labels.cache_objects + '</div>';
		html += '</div>';
		
		// cache full
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + (data.cache ? data.cache.full : config.ui.labels.not_available) + '</div>';
			html += '<div class="dash_unit_label">' + labels.cache_utilization + '</div>';
		html += '</div>';
		
		// sqlite db file size
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + (data.db.sqlite ? get_text_from_bytes(data.db.sqlite, 1) : config.ui.labels.not_available) + '</div>';
			html += '<div class="dash_unit_label">' + labels.db_disk_size + '</div>';
		html += '</div>';
		
		// jobs table row count
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + this.getNiceDashNumber(data.db.records.jobs || 0) + '</div>';
			html += '<div class="dash_unit_label">' + labels.job_db_rows + '</div>';
		html += '</div>';
		
		// servers table row count
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + this.getNiceDashNumber(data.db.records.servers || 0) + '</div>';
			html += '<div class="dash_unit_label">' + labels.server_db_rows + '</div>';
		html += '</div>';
		
		// snapshots table row count
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + this.getNiceDashNumber(data.db.records.snapshots || 0) + '</div>';
			html += '<div class="dash_unit_label">' + labels.snapshot_db_rows + '</div>';
		html += '</div>';
		
		// alerts table row count
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + this.getNiceDashNumber(data.db.records.alerts || 0) + '</div>';
			html += '<div class="dash_unit_label">' + labels.alert_db_rows + '</div>';
		html += '</div>';
		
		// activity table row count
		html += '<div class="dash_unit_box">';
			html += '<div class="dash_unit_value">' + this.getNiceDashNumber(data.db.records.activity || 0) + '</div>';
			html += '<div class="dash_unit_label">' + labels.activity_db_rows + '</div>';
		html += '</div>';
		
		this.div.find('.dash_grid').html( html );
	}
	
	renderInternalJobs() {
		// render all active internal jobs (heavy)
		// - Std Props: id, title, type, started, progress, username?
		var self = this;
		var html = '';
		
		var rows = Object.values(app.internalJobs).sort( function(a, b) {
			return (a.started < b.started) ? 1 : -1;
		} );
		
		var opts = {
			id: 't_sys_jobs',
			rows: rows,
			attribs: {
				class: 'data_grid sys_job_grid'
			}
		};
		
		html += this.getBasicGrid( opts, function(job, idx) {
			return [
				'<span class="monospace">' + job.id + '</span>',
				'<b>' + job.title + '</b>',
				
				self.getNiceInternalJobType(job.type),
				self.getNiceUser(job.username),
				
				'<div id="d_sys_job_progress_' + job.id + '">' + self.getNiceJobProgressBar(job) + '</div>',
				'<div id="d_sys_job_elapsed_' + job.id + '">' + self.getNiceJobElapsedTime(job, false, true) + '</div>',
				'<div id="d_sys_job_remaining_' + job.id + '">' + self.getNiceJobRemainingTime(job, false) + '</div>'
			];
		} );
		
		this.div.find('#d_sys_jobs > .box_content').removeClass('loading').html(html);
	}
	
	updateInternalJobs() {
		// update existing internal jobs (light)
		var self = this;
		var div = this.div;
		var bar_width = this.bar_width || 100;
		var jobs = Object.values(app.internalJobs);
		
		jobs.forEach( function(job) {
			div.find('#d_sys_job_elapsed_' + job.id).html( self.getNiceJobElapsedTime(job, false, true) );
			div.find('#d_sys_job_remaining_' + job.id).html( self.getNiceJobRemainingTime(job, false) );
			
			// update progress bar without redrawing it (so animation doesn't jitter)
			var counter = job.progress || 1;
			var cx = Math.floor( counter * bar_width );
			var label = '' + Math.floor( (counter / 1.0) * 100 ) + '%';
			var $cont = div.find('#d_sys_job_progress_' + job.id + ' > div.progress_bar_container');
			
			if ((counter == 1.0) && !$cont.hasClass('indeterminate')) {
				$cont.addClass('indeterminate').attr('title', "");
			}
			else if ((counter < 1.0) && $cont.hasClass('indeterminate')) {
				$cont.removeClass('indeterminate');
			}
			
			if (counter < 1.0) $cont.attr('title', '' + Math.floor( (counter / 1.0) * 100 ) + '%');
			
			$cont.find('> div.progress_bar_inner').css( 'width', '' + cx + 'px' );
			$cont.find('div.progress_bar_label').html( label );
		} ); // foreach job
	}
	
	renderWebSockets() {
		// render table of active web sockets
		// socket: id, ip, type, auth, username, loc, server, timeStart, ping
		var self = this;
		var sockets = this.data.sockets;
		var html = '';
		
		var rows = Object.values(sockets).filter( function(socket) { return socket.type == 'user'; } ).sort( function(a, b) {
			return (a.timeStart < b.timeStart) ? 1 : -1;
		} );
		
		var opts = {
			id: 't_sys_sockets',
			rows: rows,
			attribs: {
				class: 'data_grid sys_ws_grid'
			}
		};
		
		html += this.getBasicGrid( opts, function(socket, idx) {
			return [
				self.getNiceUser(socket.username, true),
				'<span class="monospace">' + socket.id + '</span>',
				'<span>' + self.getNiceIP(socket.ip) + '</span>',
				socket.loc ? `#${socket.loc.loc}` : config.ui.labels.not_available,
				get_text_from_seconds(app.epoch - socket.timeStart, true, true),
				substitute(config.ui.pages.System.ping_ms, { ping: socket.ping })
			];
		} );
		
		this.div.find('#d_sys_sockets > .box_content').removeClass('loading').html(html);
	}
	
	renderTerminals() {
		// render table of active server terminals
		// term: id, username, server, client, started, lastActivity, connected, pid
		var self = this;
		var terminals = this.data.terminals;
		var html = '';
		
		var rows = Object.values(terminals).sort( function(a, b) {
			return (a.started < b.started) ? 1 : -1;
		} );
		
		if (!rows.length) {
			this.div.find('#d_sys_terminals').hide();
			return;
		}
		
		var opts = {
			id: 't_sys_terminals',
			rows: rows,
			attribs: {
				class: 'data_grid sys_term_grid'
			}
		};
		
		html += this.getBasicGrid( opts, function(term, idx) {
			var cols = [
				`<span class="nowrap"><i class="mdi mdi-console"></i>${term.id}</span>`,
				term.connected ? `<span class="monospace">${term.client}</span>` : config.ui.labels.not_available,
				self.getNiceUser(term.username, true),
				self.getNiceServer( term.server, true ),
				'<span class="monospace">' + term.pid + '</span>',
				get_text_from_seconds(app.epoch - term.started, true, true),
				substitute(config.ui.pages.System.last_activity_ago, { duration: get_text_from_seconds(app.epoch - term.lastActivity, true, true) }),
				`<span class="link danger" data-server="${term.server}" data-pid="${term.pid}" onClick="$P().killCurrentProcess(this)"><b>${config.ui.links.kill_process}</b></span>`
			];
			if (!term.connected) cols.className = 'disabled';
			return cols;
		} );
		
		this.div.find('#d_sys_terminals').show();
		this.div.find('#d_sys_terminals > .box_content').removeClass('loading').html(html);
	}
	
	renderExtensions() {
		// render table of active extensions
		var self = this;
		var exts = app.extensions || [];
		var html = '';
		var rows = sort_by( exts, 'id', { copy: true } );
		
		if (!rows.length) {
			this.div.find('#d_sys_exts').hide();
			return;
		}
		
		var opts = {
			id: 't_sys_extensions',
			rows: rows,
			attribs: {
				class: 'data_grid sys_ext_grid'
			}
		};
		
		html += this.getBasicGrid( opts, function(ext, idx) {
			var url = '#Marketplace?id=' + encodeURIComponent(ext.marketplace.id);
			var icon = ext.pkg.icon || 'puzzle-outline';
			var actions = [
				// `<a href="${url}"><b>View</b></a>`,
				`<span class="link" data-id="${ext.id}" onClick="$P().configureExtension(this)"><b>${config.ui.links.configure}</b></span>`,
				`<span class="link danger" data-id="${ext.id}" onClick="$P().removeExtension(this)"><b>${config.ui.links.remove}</b></span>`
			];
			var cols = [
				`<span class="nowrap"><a href="${url}"><i class="mdi mdi-${icon}"></i><b>${ext.marketplace.id}</b></a></span>`,
				strip_html( ext.pkg.version ),
				strip_html( ext.pkg.author ),
				strip_html( ext.pkg.license ),
				strip_html( ext.pkg.description ),
				actions.join(' | ')
			];
			return cols;
		} );
		
		this.div.find('#d_sys_exts').show();
		this.div.find('#d_sys_exts > .box_content').removeClass('loading').html(html);
	}
	
	removeExtension(elem) {
		// show confirmation to delete extension and optionally restart
		var self = this;
		var ext_id = $(elem).data('id');
		var ext = find_object( app.extensions, { id: ext_id } );
		
		var title_args = { title: encode_entities(ext.marketplace.id) };
		var message = substitute(config.ui.messages.extension_remove_confirm, title_args);
		Dialog.confirmDanger( 'remove_extension', message, ['trash-can', config.ui.buttons.remove], function(result) {
			if (!result) return;
			Dialog.showProgress( 1.0, 'remove_extension' );
			
			app.api.post( 'app/delete_extension', { id: ext.marketplace.id, restart: true }, function(resp) {
				app.cacheBust = hires_time_now();
				Dialog.hideProgress();
				app.showMessage('success', substitute(config.ui.messages.marketplace_extension_removed, title_args));
			}); // api.post
		} ); // Dialog.confirmDanger
	}
	
	prompt_import_data() {
		// prompt user with instructions and warnings
		var self = this;
		var text = config.ui.intros.bulk_import_data;
		
		var html = '';
		html += `<div class="dialog_intro">${inline_marked(text)}</div>`;
		html += '<div class="dialog_box_content maximize" style="max-height:75vh; overflow-x:hidden; overflow-y:auto;">';
		
		html += this.getFormRow({
			id: 'd_sys_im_fmt',
			content: this.getFormMenuSingle({
				id: 'fe_sys_im_fmt',
				value: 'xyops',
				'data-shrinkwrap': 1
			})
		});
		
		html += '</div>';
		Dialog.confirmDanger( 'bulk_import_data', html, ['database-import', config.ui.buttons.choose_file], function(result) {
			if (!result) return;
			var fmt = $('#fe_sys_im_fmt').val();
			var $file = $('<input type="file" style="display:none">');
			$file.appendTo('body');
			$file.on('change', function() {
				if (this.files && this.files.length) self.do_import_data({ file1: this.files[0], format: fmt });
				$file.remove();
			});
			$file.get(0).click();
		} ); // confirm
		
		SingleSelect.init( $('#fe_sys_im_fmt') );
		Dialog.autoResize();
	}
	
	do_import_data(data) {
		// perform the upload given selected file from prompt
		var self = this;
		Dialog.hide();
		Dialog.showProgress( 1.0, 'system_upload_file' );
		
		// upload file now
		var form = new FormData();
		for (var key in data) {
			form.append(key, data[key]);
		}
		
		app.api.upload( 'app/admin_import_data', form, function(resp) {
			Dialog.hideProgress();
			app.showMessage('success', 'system_import_started');
		} );
	}
	
	do_export_data() {
		// select which data to export
		var self = this;
		var html = '';
		
		html += `<div class="dialog_intro">${config.ui.intros.bulk_export_data}</div>`;
		html += '<div class="dialog_box_content maximize" style="max-height:75vh; overflow-x:hidden; overflow-y:auto;">';
		
		html += this.getFormRow({
			id: 'd_sys_ex_lists',
			content: this.getFormMenuMulti({
				id: 'fe_sys_ex_lists',
				options: sort_by( config.ui.list_list, 'title', { copy: true } ),
				values: config.ui.list_list.map( function(item) { return item.id; } ),
				'data-hold': 1,
				'data-shrinkwrap': 1,
				'data-select-all': 1
				// 'data-compact': 1
			})
		});
		
		html += this.getFormRow({
			id: 'd_sys_ex_dbs',
			content: this.getFormMenuMulti({
				id: 'fe_sys_ex_dbs',
				options: sort_by( config.ui.database_list, 'title', { copy: true } ),
				values: [],
				'data-hold': 1,
				'data-shrinkwrap': 1,
				'data-select-all': 1
				// 'data-compact': 1
			})
		});
		
		html += this.getFormRow({
			id: 'd_sys_ex_extras',
			content: this.getFormMenuMulti({
				id: 'fe_sys_ex_extras',
				options: sort_by( config.ui.extra_list, 'title', { copy: true } ),
				values: [],
				'data-hold': 1,
				'data-shrinkwrap': 1,
				'data-select-all': 1
				// 'data-compact': 1
			})
		});
		
		html += '</div>';
		Dialog.confirm( 'bulk_export_data', html, ['database-export', config.ui.buttons.export_now], function(result) {
			if (!result) return;
			app.clearError();
			
			// prepare request
			var lists = $('#fe_sys_ex_lists').val();
			var indexes = $('#fe_sys_ex_dbs').val();
			var extras = $('#fe_sys_ex_extras').val();
			
			if (!lists.length && !indexes.length && !extras.length) {
				return app.doError('system_export_no_selection');
			}
			
			Dialog.hide();
			
			// fetch transfer token
			app.api.post( 'app/get_transfer_token', { lists, indexes, extras }, function(resp) {
				window.location = app.base_api_url + '/app/admin_export_data?token=' + resp.token;
			}); // api.post
		});
		
		MultiSelect.init( $('#fe_sys_ex_lists, #fe_sys_ex_dbs, #fe_sys_ex_extras') );
		Dialog.autoResize();
	}
	
	do_delete_data() {
		// delete selected data
		var self = this;
		var html = '';
		
		html += `<div class="dialog_intro">${config.ui.intros.delete_system_data}</div>`;
		html += '<div class="dialog_box_content maximize" style="max-height:75vh; overflow-x:hidden; overflow-y:auto;">';
		
		html += this.getFormRow({
			id: 'd_sys_del_lists',
			content: this.getFormMenuMulti({
				id: 'fe_sys_ex_lists',
				options: sort_by( config.ui.list_list.concat([ { id: 'stats', title: config.ui.menu_bits.system_stat_history, icon: 'chart-scatter-plot' } ]), 'title', { copy: true } ),
				values: [],
				'data-hold': 1,
				'data-shrinkwrap': 1,
				'data-select-all': 1
				// 'data-compact': 1
			})
		});
		
		html += this.getFormRow({
			id: 'd_sys_del_dbs',
			content: this.getFormMenuMulti({
				id: 'fe_sys_ex_dbs',
				options: sort_by( config.ui.database_list, 'title', { copy: true } ),
				values: [],
				'data-hold': 1,
				'data-shrinkwrap': 1,
				'data-select-all': 1
				// 'data-compact': 1
			})
		});
		
		html += '</div>';
		Dialog.confirmDanger( 'delete_system_data', html, ['trash-can', config.ui.buttons.delete_now], function(result) {
			if (!result) return;
			app.clearError();
			
			// prepare request
			var items = [];
			var lists = $('#fe_sys_ex_lists').val();
			var dbs = $('#fe_sys_ex_dbs').val();
			
			if (lists.includes('users')) {
				items.push({ type: 'users' });
			}
			
			if (lists.includes('buckets')) {
				items.push({ type: 'bucketData' });
				items.push({ type: 'bucketFiles' });
			}
			if (lists.includes('secrets')) {
				items.push({ type: 'secretData' });
			}
			
			lists.forEach( function(list) {
				items.push({ type: 'list', key: 'global/' + list });
			} );
			
			dbs.forEach( function(db) {
				items.push({ type: 'index', index: db });
			} );
			
			if (!items.length) return app.doError('system_delete_no_selection');
			
			// Match TextSelect's normalization for the typed confirmation.
			var confirmation = config.ui.pages.System.delete_confirmation;
			var expected_word = confirmation.word.replace(/["']+/g, '').trim().toLowerCase();
			var final_opts = {
				elem: '#btn_dialog_confirm',
				title: substitute(confirmation.title, { word: encode_entities(confirmation.word) }),
				danger: true,
				icon: 'trash-can-outline',
				confirm: config.ui.buttons.confirm,
				trim: true,
				lower: true,
				validate: new RegExp('^' + escape_regexp(expected_word) + '$'),
				
				callback: function(value) {
					if (value !== expected_word) return;
					Dialog.hide();
					
					// start the job
					app.api.post( 'app/admin_delete_data', { items }, function(resp) {
						app.showMessage('success', 'system_delete_started');
					}); // api.post
				}
			};
			
			TextSelect.popupQuickMenu(final_opts);
		});
		
		MultiSelect.init( $('#fe_sys_ex_lists, #fe_sys_ex_dbs') );
		Dialog.autoResize();
	}
	
	do_run_maint() {
		// run daily maintenance manually
		var self = this;
		var html = config.ui.intros.run_maintenance;
		
		Dialog.confirm( 'run_maintenance', html, ['database-clock', config.ui.buttons.run_now], function(result) {
			if (!result) return;
			Dialog.hide();
			
			app.api.post( 'app/admin_run_maintenance', {}, function(resp) {
				app.showMessage('success', 'system_maintenance_started');
			}); // api.post
		} ); // confirm
	}
	
	do_optimize_db() {
		// optimize database manually (sqlite)
		var self = this;
		var html = config.ui.intros.optimize_database;
		
		Dialog.confirm( 'optimize_database', html, ['database-refresh', config.ui.buttons.optimize_now], function(result) {
			if (!result) return;
			Dialog.hide();
			
			app.api.post( 'app/admin_run_optimization', {}, function(resp) {
				app.showMessage('success', 'system_optimization_started');
			}); // api.post
		} ); // confirm
	}
	
	do_reset_stats() {
		// reset daily stats or job rate limit windows
		var self = this;
		var html = '';
		
		html += `<div class="dialog_intro">${config.ui.intros.reset_system_stats}</div>`;
		html += '<div class="dialog_box_content maximize scroll">';
		
		html += this.getFormRow({
			id: 'd_sys_stat_reset',
			content: this.getFormMenuSingle({
				id: 'fe_sys_stat_reset',
				value: 'daily',
				'data-shrinkwrap': 1
			})
		});
		
		html += this.getFormRow({
			id: 'd_sys_stat_mode',
			content: this.getFormMenuSingle({
				id: 'fe_sys_stat_mode',
				value: 'zero',
				'data-shrinkwrap': 1
			})
		});
		
		html += '</div>';
		Dialog.confirmDanger( 'reset_system_stats', html, ['skip-previous-circle', config.ui.buttons.reset_now], function(result) {
			if (!result) return;
			
			var id = $('#fe_sys_stat_reset').val();
			Dialog.hide();
			
			if (id == 'daily') {
				var recount = !!( $('#fe_sys_stat_mode').val() == 'recount' );
				app.api.post( 'app/admin_reset_daily_stats', { recount }, function(resp) {
					app.showMessage('success', recount ? 'system_stats_recounting' : 'system_stats_reset');
				}); // api.post
			}
			else if (id == 'rates') {
				app.api.post( 'app/admin_reset_job_rate_limits', {}, function(resp) {
					app.showMessage('success', 'system_rate_limits_reset');
				}); // api.post
			}
			else if (id == 'sync') {
				app.api.post( 'app/update_global_state', { sync: {} }, function(resp) {
					app.showMessage('success', 'system_sync_flags_reset');
				}); // api.post
			}
		} ); // confirm
		
		$('#fe_sys_stat_reset').on('change', function() {
			$('#d_sys_stat_mode').toggle( $(this).val() == 'daily' );
		});
		
		SingleSelect.init('#fe_sys_stat_reset, #fe_sys_stat_mode');
		Dialog.autoResize();
	}
	
	do_test_job() {
		// start test job (60s)
		app.api.post( 'app/test_internal_job', {}, function(resp) {
			app.showMessage('success', 'system_test_job_started');
		} ); // api resp
	}
	
	do_upgrade_satellite(default_targets) {
		// upgrade satellite on selected worker servers
		var self = this;
		var html = '';
		
		html += `<div class="dialog_intro markdown-inline">` + inline_marked(config.ui.intros.upgrade_worker_servers) + `</div>`;
		html += '<div class="dialog_box_content maximize" style="max-height:75vh; overflow-x:hidden; overflow-y:auto;">';
		
		// targets
		html += this.getFormRow({
			id: 'd_sys_sat_targets',
			content: this.getFormMenuMulti({
				id: 'fe_sys_sat_targets',
				options: [].concat(
					this.buildOptGroup(app.groups, config.ui.menu_bits.wf_targets_groups, 'server-network'),
					this.buildServerOptGroup(config.ui.menu_bits.wf_targets_servers, 'router-network', true)
				),
				values: default_targets || [],
				'data-hold': 1,
				'data-shrinkwrap': 1
			})
		});
		
		// release version
		html += this.getFormRow({
			id: 'd_sys_sat_release',
			content: this.getFormMenuSingle({
				id: 'fe_sys_sat_release',
				options: [ { id: '', title: config.ui.menu_bits.generic_loading } ],
				value: app.getPref('sys.sat_release') || '',
				'data-shrinkwrap': 1
			})
		});
		
		// delay between
		html += this.getFormRow({
			id: 'd_sys_sat_stagger',
			content: this.getFormRelativeTime({
				id: 'fe_sys_sat_stagger',
				value: app.getPref('sys.sat_stagger') ?? 30
			})
		});
		
		// release notes
		html += this.getFormRow({
			label: '<span id="s_sys_rel_notes_label"></span>',
			content: `<div id="d_sys_rel_notes" class="markdown-body" style="margin-top:1em">...</div>`
		});
		
		html += '</div>';
		Dialog.confirmDanger( 'upgrade_worker_servers', html, ['cloud-upload-outline', config.ui.buttons.upgrade_now], function(result) {
			if (!result) return;
			app.clearError();
			
			var targets = $('#fe_sys_sat_targets').val();
			if (!targets.length) return app.badField('#fe_sys_sat_targets');
			
			var release = $('#fe_sys_sat_release').val();
			var stagger = parseInt( $('#fe_sys_sat_stagger').val() ) || 0;
			
			// save values in prefs for next time
			app.setPref('sys.sat_release', release);
			app.setPref('sys.sat_stagger', stagger);
			
			Dialog.hide();
			
			// start the job
			app.api.post( 'app/admin_upgrade_workers', { targets, release, stagger }, function(resp) {
				app.showMessage('success', 'system_upgrade_started');
			}); // api.post
		}); // confirm
		
		SingleSelect.init('#fe_sys_sat_release');
		MultiSelect.init( $('#fe_sys_sat_targets') );
		RelativeTime.init( $('#fe_sys_sat_stagger') );
		Dialog.autoResize();
		
		var release_data = null;
		var change_release_version = function() {
			var rel = $('#fe_sys_sat_release').val();
			if (rel == 'airgap') {
				$('#d_sys_rel_notes').html(config.ui.pages.System.release_notes_airgap);
				return;
			}
			var release = find_object( release_data, { tag_name: rel } ) || release_data[0];
			var html = marked.parse(release.body, config.ui.marked_config);
			$('#s_sys_rel_notes_label').html( substitute(config.ui.pages.System.release_notes_title, { release: encode_entities(release.name) }) );
			$('#d_sys_rel_notes').html( html ).find('a[href]').attr('target', 'blank');
			var $diff_link = $('#d_sys_rel_notes').find('a[href*="/pixlcore/xysat/compare/"]');
			$diff_link.html( basename($diff_link.text()) + '<i style="padding-left:3px" class="mdi mdi-open-in-new"></i>' );
			Dialog.autoResize();
		};
		
		// load release list
		app.api.get( 'app/get_satellite_releases', { verbose: 1 }, function(resp) {
			var title_map = {
				latest: (resp.releases && resp.releases[1]) ?
					substitute(config.ui.menu_bits.latest_stable_version, { version: resp.releases[1] }) :
					config.ui.menu_bits.latest_stable_label,
				airgap: config.ui.menu_bits.airgap_custom
			};
			
			var items = (resp.releases || []).map( function(release) {
				return { id: release, title: title_map[release] || release.replace(/^v([\d\.]+)$/, (match, version) => substitute(config.ui.menu_bits.release_version, { version })), icon: title_map[release] ? 'tag-text' : 'tag-text-outline' };
			} );
			
			// change menu items and fire onChange event for redraw
			$('#fe_sys_sat_release').html( render_menu_options( items, items[0].id ) ).trigger('change');
			
			// grab full release data for notes
			release_data = resp.data;
			
			$('#fe_sys_sat_release').on('change', change_release_version);
			change_release_version();
		} ); // api.get
	}
	
	do_upgrade_masters(default_targets) {
		// upgrade selected masters
		var self = this;
		var html = '';
		
		html += `<div class="dialog_intro markdown-inline">` + inline_marked(config.ui.intros.upgrade_conductor_servers) + `</div>`;
		html += '<div class="dialog_box_content maximize" style="max-height:75vh; overflow-x:hidden; overflow-y:auto;">';
		
		// targets
		var masters = sort_by( Object.values(app.masters), 'id' ).filter( function(host) { return !!host.online; } ).map( function(host) { 
			return { 
				id: host.id, 
				title: app.formatHostname(host.id) + ' (v' + host.version + ')', 
				icon: host.master ? 'database' : 'database-outline' 
			}; 
		} );
		
		html += this.getFormRow({
			id: 'd_sys_multi_targets',
			content: this.getFormMenuMulti({
				id: 'fe_sys_multi_targets',
				options: masters,
				values: default_targets || [],
				'data-hold': 1,
				'data-shrinkwrap': 1
			})
		});
		
		// release version
		html += this.getFormRow({
			id: 'd_sys_multi_release',
			content: this.getFormMenuSingle({
				id: 'fe_sys_multi_release',
				options: [ { id: '', title: config.ui.menu_bits.generic_loading } ],
				value: app.getPref('sys.multi_release') || '',
				'data-shrinkwrap': 1
			})
		});
		
		// delay between
		html += this.getFormRow({
			id: 'd_sys_multi_stagger',
			content: this.getFormRelativeTime({
				id: 'fe_sys_multi_stagger',
				value: app.getPref('sys.multi_stagger') ?? 60
			})
		});
		
		// release notes
		html += this.getFormRow({
			label: '<span id="s_sys_rel_notes_label"></span>',
			content: `<div id="d_sys_rel_notes" class="markdown-body" style="margin-top:1em">...</div>`
		});
		
		html += '</div>';
		Dialog.confirmDanger( 'upgrade_conductor_servers', html, ['database-arrow-up-outline', config.ui.buttons.upgrade_now], function(result) {
			if (!result) return;
			app.clearError();
			
			var targets = $('#fe_sys_multi_targets').val();
			if (!targets.length) return app.badField('#fe_sys_multi_targets');
			
			var release = $('#fe_sys_multi_release').val();
			var stagger = parseInt( $('#fe_sys_multi_stagger').val() ) || 0;
			
			// save values in prefs for next time
			app.setPref('sys.multi_release', release);
			app.setPref('sys.multi_stagger', stagger);
			
			Dialog.hide();
			
			// start the job
			app.api.post( 'app/admin_upgrade_masters', { targets, release, stagger }, function(resp) {
				app.showMessage('success', 'system_upgrade_started');
			}); // api.post
		}); // confirm
		
		SingleSelect.init('#fe_sys_multi_release');
		MultiSelect.init( $('#fe_sys_multi_targets') );
		RelativeTime.init( $('#fe_sys_multi_stagger') );
		Dialog.autoResize();
		
		var release_data = null;
		var change_release_version = function() {
			var rel = $('#fe_sys_multi_release').val();
			if (rel == 'airgap') {
				$('#d_sys_rel_notes').html(config.ui.pages.System.release_notes_airgap);
				return;
			}
			var release = find_object( release_data, { tag_name: rel } ) || release_data[0];
			var html = marked.parse(release.body, config.ui.marked_config);
			$('#s_sys_rel_notes_label').html( substitute(config.ui.pages.System.release_notes_title, { release: encode_entities(release.name) }) );
			$('#d_sys_rel_notes').html( html ).find('a[href]').attr('target', 'blank');
			var $diff_link = $('#d_sys_rel_notes').find('a[href*="/pixlcore/xyops/compare/"]');
			$diff_link.html( basename($diff_link.text()) + '<i style="padding-left:3px" class="mdi mdi-open-in-new"></i>' );
			Dialog.autoResize();
		};
		
		// load release list
		app.api.get( 'app/get_master_releases', { verbose: 1 }, function(resp) {
			var title_map = {
				latest: (resp.releases && resp.releases[1]) ?
					substitute(config.ui.menu_bits.latest_stable_version, { version: resp.releases[1] }) :
					config.ui.menu_bits.latest_stable_label
			};
			
			var items = (resp.releases || []).map( function(release) {
				return { id: release, title: title_map[release] || release.replace(/^v([\d\.]+)$/, (match, version) => substitute(config.ui.menu_bits.release_version, { version })), icon: title_map[release] ? 'tag-text' : 'tag-text-outline' };
			} );
			
			// change menu items and fire onChange event for redraw
			$('#fe_sys_multi_release').html( render_menu_options( items, items[0].id ) ).trigger('change');
			
			// grab full release data for notes
			release_data = resp.data;
			
			$('#fe_sys_multi_release').on('change', change_release_version);
			change_release_version();
		} ); // api.get
	}
	
	do_rotate_secret_key() {
		// show dialog to confirm secret key rotation, and collect an admin password
		var self = this;
		var html = '';
		
		html += `<div class="dialog_intro">${config.ui.intros.rotate_secret_key}</div>`;
		html += '<div class="dialog_box_content maximize" style="max-height:75vh; overflow-x:hidden; overflow-y:auto;">';
		
		html += this.getFormRow({
			id: 'd_sys_user_password',
			content: this.getFormText({
				type: 'password',
				id: 'fe_sys_user_password',
				class: 'monospace',
				spellcheck: 'false',
				autocomplete: 'current-password',
				value: ''
			}),
			suffix: app.get_password_toggle_html()
		});
		
		html += '</div>';
		Dialog.confirmDanger( 'rotate_secret_key', html, ['key-wireless', config.ui.buttons.rotate_now], function(result) {
			if (!result) return;
			app.clearError();
			
			var password = $('#fe_sys_user_password').val();
			if (!password.length) return app.badField('#fe_sys_user_password');
			Dialog.hide();
			
			// start the job
			app.api.post( 'app/admin_rotate_secret_key', { password }, function(resp) {
				app.showMessage('success', 'system_key_rotation_started');
			}); // api.post
		}); // confirm
		
		Dialog.autoResize();
	}
	
	do_send_test_email() {
		// prompt user for an email address to send a test mail to
		var self = this;
		var html = '';
		
		html += `<div class="dialog_intro">${config.ui.intros.send_test_email}</div>`;
		html += '<div class="dialog_box_content maximize scroll">';
		
		html += this.getFormRow({
			id: 'd_sys_email',
			content: this.getFormText({
				type: 'text',
				id: 'fe_sys_email',
				spellcheck: 'false',
				value: app.user.email
			})
		});
		
		html += '</div>';
		Dialog.confirm( 'send_test_email', html, ['email-fast-outline', config.ui.buttons.send_now], function(result) {
			if (!result) return;
			app.clearError();
			
			var to = $('#fe_sys_email').val().trim();
			if (!to.length) return app.badField('#fe_sys_email');
			Dialog.hide();
			Dialog.showProgress( 1.0, 'system_send_test_email' );
			
			// send it
			app.api.post( 'app/admin_send_test_email', { to }, function(resp) {
				// resp: { code, err, description, details }
				Dialog.hide();
				
				var title = '';
				var md = '';
				
				if (resp.err) {
					title = `<span class="danger"><i class="mdi mdi-alert-decagram">&nbsp;</i>${config.ui.titles.test_email_failed}</span>`;
				}
				else {
					title = `<span style="color:var(--green)"><i class="mdi mdi-check-circle-outline">&nbsp;</i>${config.ui.titles.test_email_sent}</span>`;
				}
				
				md += substitute(config.ui.pages.System.test_email_result, { description: resp.description, details: resp.details });
				
				self.viewMarkdownAuto(title, md);
			}); // api.post
		}); // confirm
		
		Dialog.autoResize();
	}
	
	do_diag_report() {
		// show diagnostic report for copying into issue tracker
		var self = this;
		var redacts = app.users.map( user => user.username );
		var report = config.ui.pages.System.diagnostic_report;
		var md = '# ' + report.title + "\n";
		
		var user = app.user;
		var ropts = Intl.DateTimeFormat().resolvedOptions();
		var lang = ropts.locale.match(/\-/) ? ropts.locale.split(/\-/).shift() : ropts.locale.toLowerCase();
		var reg = ropts.locale.match(/\-/) ? ropts.locale.split(/\-/).pop() : ropts.locale.toUpperCase();
		
		md += `\n`;
		md += `- **${report.fields.date_time}:** ` + this.getNiceDateTimeText(time_now()) + `\n`;
		md += `- **${report.fields.timezone}:** ` + (app.user.timezone || config.tz) + `\n`;
		md += `- **${report.fields.language}:** ` + (user.language || lang) + `\n`;
		md += `- **${report.fields.region}:** ` + (user.region || reg) + `\n`;
		md += `- **${report.fields.conductors}:** ` + commify(num_keys(app.masters)) + `\n`;
		md += `- **${report.fields.servers}:** ` + commify(num_keys(app.servers)) + `\n`;
		
		// conductors
		md += "\n## " + report.conductors + "\n";
		
		Object.values(app.masters).forEach( function(item, idx) {
			var num = idx + 1;
			var stats = item.stats;
			var os = stats.os || {};
			
			md += "\n### " + substitute(report.conductor_heading, { number: num, primary: item.master ? report.primary : '' }) + "\n";
			
			md += `\n`;
			md += `- **${report.fields.host_id}:** ` + substitute(report.redacted_id, { id: item.id.substring(0, 4) }) + "\n";
			if (!item.master) {
				md += `- **${report.fields.online}:** ` + (item.online ? report.yes : report.no) + `\n`;
				md += `- **${report.fields.ping}:** ` + item.ping + `ms\n`;
			}
			md += `- **${report.fields.xyops_version}:** ` + (stats.xyops || report.unknown) + `\n`;
			md += `- **${report.fields.node_js_version}:** ` + (stats.node || report.unknown) + `\n`;
			md += `- **${report.fields.run_mode}:** ` + (stats.foreground ? report.foreground : report.daemon) + `\n`;
			md += `- **${report.fields.memory_usage}:** ` + get_text_from_bytes(stats.mem) + `\n`;
			
			md += `- **${report.fields.os_platform}:** ` + (os.platform || report.unknown) + `\n`;
			md += `- **${report.fields.os_release}:** ` + (os.release || report.unknown) + `\n`;
			md += `- **${report.fields.os_arch}:** ` + (os.arch || report.unknown) + `\n`;
			
			md += `- **${report.fields.cpu_cores}:** ` + commify(os.cpus || 0) + `\n`;
			md += `- **${report.fields.total_memory}:** ` + get_text_from_bytes(os.totalmem || 0) + `\n`;
			md += `- **${report.fields.free_memory}:** ` + get_text_from_bytes(os.freemem || 0) + `\n`;
			md += `- **${report.fields.load_averages}:** ` + (os.loadavg || ['0']).map( avg => short_float(avg) ).join(' ') + `\n`;
			
			redacts.push( item.id );
		} ); // foreach master
		
		// servers
		md += "\n## " + report.servers + "\n";
		
		Object.values(app.servers).forEach( function(item, idx) {
			var num = idx + 1;
			var info = item.info;
			var os = info.os;
			if (!info.process) info.process = {};
			
			md += "\n### " + substitute(report.server_heading, { number: num }) + "\n";
			
			md += `\n`;
			md += `- **${report.fields.server_id}:** \`` + item.id + `\`\n`;
			md += `- **${report.fields.hostname}:** ` + substitute(report.redacted_id, { id: item.hostname.substring(0, 4) }) + "\n";
			md += `- **${report.fields.xysat_version}:** ` + (info.satellite || report.unknown) + `\n`;
			md += `- **${report.fields.node_js_version}:** ` + (info.node || report.unknown) + `\n`;
			md += `- **${report.fields.virtualization}:** ` + self.getNiceVirtText(info.virt) + `\n`;
			md += `- **${report.fields.memory_usage}:** ` + get_text_from_bytes(info.process.mem || 0) + `\n`;
			
			md += `- **${report.fields.os_platform}:** ` + (os.platform || report.unknown) + `\n`;
			md += `- **${report.fields.os_release}:** ` + (os.release || report.unknown) + `\n`;
			md += `- **${report.fields.os_arch}:** ` + (os.arch || report.unknown) + `\n`;
			
			md += `- **${report.fields.cpu_cores}:** ` + commify(info.cpu.cores || 0) + `\n`;
			md += `- **${report.fields.total_memory}:** ` + get_text_from_bytes(info.memory.total || 0) + `\n`;
			md += `- **${report.fields.free_memory}:** ` + get_text_from_bytes(info.memory.free || 0) + `\n`;
			md += `- **${report.fields.load_average}:** ` + (info.cpu.avgLoad ? short_float(info.cpu.avgLoad) : report.unknown) + `\n`;
			
			redacts.push( item.hostname );
			redacts.push( item.ip );
		}); // foreach server
		
		if (!num_keys(app.servers)) md += "\n" + report.no_servers + "\n";
		
		// storage config
		var data = this.data;
		var stats = app.stats;
		
		md += "\n## " + report.storage + "\n";
		
		md += `\n`;
		md += `- **${report.fields.storage_engine}:** ` + data.storage_engine + `\n`;
		if (data.storage_engine == 'Hybrid') {
			md += `- **${report.fields.hybrid_config}:** ` + data.hybrid_config.docEngine + ' / ' + data.hybrid_config.binaryEngine + `\n`;
		}
		
		if (data.db.sqlite) {
			md += `- **${report.fields.db_memory_usage}:** ` + get_text_from_bytes(stats.memoryUsage.external || 0) + `\n`;
			md += `- **${report.fields.db_disk_size}:** ` + get_text_from_bytes(data.db.sqlite) + `\n`;
		}
		
		if (data.cache) {
			md += `- **${report.fields.cache_memory}:** ` + get_text_from_bytes(data.cache.bytes) + `\n`;
			md += `- **${report.fields.cache_objects}:** ` + commify(data.cache.count) + `\n`;
			md += `- **${report.fields.cache_utilization}:** ` + data.cache.full + `\n`;
		}
		
		md += `- **${report.fields.jobs_db_rows}:** ` + commify(data.db.records.jobs || 0) + `\n`;
		
		// fetch warnings / errors / critical from activity
		Dialog.showProgress( 1.0, 'system_diagnostic_report' );
		
		var dargs = this.getDateArgsTZ( time_now() );
		var cur_month = this.parseDateTZ( dargs.year + '-' + dargs.month + '-01 00:00:00' ); // get epoch of midnight on first month day
		var opts = {
			query: 'action:critical|error|warning date:>=' + cur_month,
			offset: 0,
			limit: 50
		};
		
		app.api.get( 'app/search_activity', opts, function(resp) {
			if (!resp.rows) resp.rows = [];
			Dialog.hide();
			
			// summary table
			md += "\n## " + report.recent_activity + "\n";
			
			if (resp.rows.length) {
				md += `\n`;
				md += report.activity_table_header;
				
				resp.rows.forEach( function(item) {
					var cols = [
						self.getShortDateTimeText(item.epoch),
						report.severity[item.action] || ucfirst(item.action),
						item.description || config.ui.labels.no_description
					];
					md += "| " + cols.join(' | ') + " |\n";
				} );
			}
			else {
				md += "\n" + report.none_found + "\n";
			}
			
			// crash reports
			md += "\n## " + report.critical_reports + "\n";
			
			var crits = resp.rows.filter( row => row.action == 'critical' && row.details );
			if (crits.length) {
				crits.forEach( function(item, idx) {
					var num = idx + 1;
					md += "\n### " + substitute(report.report_heading, { number: num }) + "\n";
					
					md += `\n`;
					md += `- **${report.fields.report_id}:** \`` + item.id + `\`\n`;
					md += `- **${report.fields.date_time}:** ` + self.getNiceDateTimeText(item.epoch) + `\n`;
					md += `- **${report.fields.description}:** ` + item.description + `\n`;
					
					md += `\n`;
					md += item.details.trim() + `\n`;
				} );
			}
			else {
				md += "\n" + report.none_found + "\n";
			}
			
			md += "\n" + report.end + "\n";
			
			md += "\n" + report.user_note + "\n";
			
			var redacted = config.ui.labels.redacted_parens;
			
			// apply reacts to regexp
			try { 
				var re = new RegExp( '(' + redacts.map( str => escape_regexp(str) ).join('|') + ')', 'ig' );
				md = md.replace( re, () => redacted );
			}
			catch (e) {;}
			
			// redact all ip-looking strings
			md = md.replace( /\b(::ffff:)?(\d+\.\d+\.\d+\.\d+)\b/g, () => redacted );
			md = md.replace( /\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}\b/g, () => redacted );
			
			self.viewMarkdownAuto(config.ui.titles.view_diagnostic_report, md, null, true);
		} ); // api.get
	}
	
	getNiceSounds() {
		// get nice list of sounds suitable for menu
		return app.sounds.map( function(filename) {
			return { id: filename, title: toTitleCase( filename.replace(/\.\w+$/, '').replace(/-/g, ' ') ) };
		} );
	}
	
	playCurrentSound() {
		// play current sound if one is selected
		var sound = $('#fe_bm_sound').val();
		if (sound) app.playSound(sound);
	}
	
	do_broadcast_message() {
		// prompt user for custom message and sound effect
		var self = this;
		var html = '';
		
		html += `<div class="dialog_intro">${config.ui.intros.broadcast_message}</div>`;
		html += '<div class="dialog_box_content maximize scroll">';
		
		// type
		html += this.getFormRow({
			id: 'd_bm_type',
			content: this.getFormMenuSingle({
				id: 'fe_bm_type',
				value: '',
				default_icon: '',
			})
		});
		
		// message
		html += this.getFormRow({
			id: 'd_bm_message',
			content: this.getFormTextarea({
				id: 'fe_bm_message',
				rows: 5,
				value: ''
			})
		});
		
		// play sound
		html += this.getFormRow({
			id: 'd_bm_sound',
			content: this.getFormMenuSingle({
				id: 'fe_bm_sound',
				options: [ { id: '', title: config.ui.menu_bits.generic_none } ].concat( this.getNiceSounds() ),
				value: '',
				default_icon: 'volume-high',
				onChange: '$P().playCurrentSound()'
			}),
			suffix: `<div class="form_suffix_icon mdi mdi-play-circle-outline" title="${encode_attrib_entities(config.ui.tooltips.preview_sound)}" onClick="$P().playCurrentSound()" onMouseDown="event.preventDefault();"></div>`
		});
		
		html += '</div>';
		Dialog.confirm( 'broadcast_message', html, ['bullhorn', config.ui.buttons.send_now], function(result) {
			if (!result) return;
			app.clearError();
			
			var type = $('#fe_bm_type').val();
			var sound = $('#fe_bm_sound').val();
			var message = strip_html( $('#fe_bm_message').val().trim() );
			if (!message.length) return app.badField('#fe_bm_message');
			
			message = substitute(config.ui.messages.system_broadcast_from, { sender: app.user.full_name, message });
			
			Dialog.hide();
			Dialog.showProgress( 1.0, 'system_broadcast_message' );
			
			// send it
			app.api.post( 'app/admin_broadcast_message', { type, message, sound }, function(resp) {
				Dialog.hide();
			}); // api.post
		}); // confirm
		
		SingleSelect.init( $('#fe_bm_type, #fe_bm_sound') );
		Dialog.autoResize();
	}
	
	do_master_cmd(cmds) {
		// send command to control master server
		var item = find_object( Object.values(app.masters), { online: true, master: true } );
		if (!item) return; // sanity
		
		var params = {
			host: item.id,
			commands: cmds
		};
		
		var title_key = 'system_' + cmds[0] + '_conductor';
		var message = substitute(config.ui.messages[cmds[0] + '_conductor_confirm'], { host: encode_entities(item.id) });
		
		Dialog.confirmDanger( title_key, message, ['alert-decagram', config.ui.buttons.confirm], function(result) {
			if (result) {
				Dialog.hide();
				app.api.post( 'app/master_command', params, function(resp) {
					app.showMessage('success', 'server_command_sent');
				} ); // api resp
			}
		} ); // confirm
	}
	
	upgrade_master() {
		this.do_master_cmd(["upgrade"]);
	}
	
	restart_master() {
		this.do_master_cmd(["restart"]);
	}
	
	shutdown_master() {
		this.do_master_cmd(["stop"]);
	}
	
	remove_master() {
		this.do_master_cmd(["remove"]);
	}
	
	refreshData() {
		// refresh stats every minute
		var self = this;
		
		app.api.get( 'app/admin_stats', {}, function(resp) {
			if (!self.active) return; // sanity
			self.data = resp.stats;
			self.renderSystemComponents();
			self.renderWebSockets();
			self.renderTerminals();
		});
	}
	
	handleStatusUpdate(data) {
		// did things change that we care about
		if (data.internalJobsChanged) this.renderInternalJobs();
		else this.updateInternalJobs();
	}
	
	onStatusUpdate(data) {
		// called every 1s from websocket
		this.handleStatusUpdate(data);
	}
	
	onDataUpdate(key, data) {
		// refresh list if masters were updated
		if (key == 'stats') this.refreshData();
	}
	
	onPageUpdate(pcmd, pdata) {
		// refresh data if internal job completed
		if (pcmd == 'internal_job_completed') this.refreshData();
	}
	
	onDeactivate() {
		// called when page is deactivated
		delete this.data;
		this.div.html( '' );
		return true;
	}
	
};
