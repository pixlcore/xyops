// Page Utilities

// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

Page.PageUtils = class PageUtils extends Page.Base {
	
	setupEditTriggers(elem) {
		// rig all form elements to triger save button highlight
		if (!elem) elem = this.div;
		elem.find('input, textarea, select').on('change', this.triggerEditChange.bind(this));
		elem.find('input, textarea').on('input', this.triggerEditChange.bind(this));
		if (this.editor) this.editor.on('change', this.triggerEditChange.bind(this));
		
		// allow cancel button to be clicked via hot key initially
		$('.button.cancel').attr('id', 'btn_close');
		
		// if page is in rollback draft mode, trigger the button right away
		if (this.args.rollback) this.triggerEditChange();
	}
	
	triggerEditChange() {
		// highlight save button
		var $btn = $('.button.save');
		if ($btn.length && !$btn.hasClass('primary')) {
			$btn.addClass('primary pulse');
			setTimeout( function() { $btn.removeClass('pulse'); }, 1000 );
			$('.button.cancel > span').html( config.ui.buttons.cancel );
			$('.button.cancel').attr('id', '');
		}
	}
	
	triggerSaveComplete() {
		// remove highlight on save button
		$('.button.save').removeClass('primary pulse');
		$('.button.cancel > span').html( config.ui.buttons.close );
		$('.button.cancel').attr('id', 'btn_close');
	}
	
	hasUnsavedChanges() {
		// return true if current page has unsaved changes
		if (this.args && String(this.args.sub).match(/^(new|edit)$/) && app.comm.socket && app.comm.socket.connected && $('.button.save').hasClass('primary')) {
			return true;
		}
		return false;
	}
	
	showNavLeaveConfirm(anchor) {
		// show confirmation dialog before leaving page
		var text = `You have unsaved changes on the current page.  Are you sure you want to leave and discard them?`;
		
		Dialog.confirmDanger( 'Discard Unsaved Changes?', text, ['trash-can', 'Discard'], function(result) {
			if (!result) return;
			$('.button.save').removeClass('primary');
			Nav.go(anchor);
		} ); // confirm
	}
	
	goRevisionHistory(opts) {
		// jump intp revision history view for parent page
		var self = this;
		this.revHistOpts = opts;
		
		var args = this.args;
		if (!args.offset) args.offset = 0;
		if (!args.limit) args.limit = 25;
		
		var date_items = config.ui.date_range_menu_items;
		
		var html = '';
		html += '<div class="box" style="border:none;">';
		html += '<div class="box_content" style="padding:20px;">';
			
			// options
			html += '<div class="form_grid four" style="margin-bottom:0px">';
				
				// item menu
				html += '<div class="form_cell">';
					html += this.getFormRow({
						label: opts.itemMenu.label,
						content: this.getFormMenuSingle({
							id: 'fe_rh_id',
							title: opts.itemMenu.title,
							options: opts.itemMenu.options,
							value: args.id || '',
							default_icon: opts.itemMenu.default_icon,
							'data-shrinkwrap': 1
						})
					});
				html += '</div>';
				
				// user
				html += '<div class="form_cell">';
					html += this.getFormRow({
						label: '<i class="icon mdi mdi-account">&nbsp;</i>User:',
						content: this.getFormMenuSingle({
							id: 'fe_rh_username',
							title: 'Select User',
							options: [['', 'Any User']].concat( app.users.map( function(user) {
								return { id: user.username, title: user.full_name, icon: user.icon || '' };
							} ) ),
							value: args.username || '',
							default_icon: 'account',
							'data-shrinkwrap': 1,
							'data-private': 1
						})
					});
				html += '</div>';
				
				// date
				html += '<div class="form_cell">';
					html += this.getFormRow({
						label: '<i class="icon mdi mdi-calendar-multiple">&nbsp;</i>Date Range:',
						content: this.getFormMenuSingle({
							id: 'fe_rh_date',
							title: 'Date Range',
							options: date_items.map( function(item) { 
								return item[0] ? { id: item[0], title: item[1], icon: 'calendar-range' } : item; 
							} ),
							value: args.date,
							'data-shrinkwrap': 1
						})
					});
				html += '</div>';
				
				// sort
				html += '<div class="form_cell">';
					var sort_items = [
						{ id: 'date_desc', title: 'Newest on Top', icon: 'sort-descending' },
						{ id: 'date_asc', title: 'Oldest on Top', icon: 'sort-ascending' }
					];
					html += this.getFormRow({
						label: '<i class="icon mdi mdi-sort">&nbsp;</i>Sort Results:',
						content: this.getFormMenuSingle({
							id: 'fe_rh_sort',
							title: 'Sort Results',
							options: sort_items,
							value: args.sort,
							'data-shrinkwrap': 1
						})
					});
				html += '</div>';
				
			html += '</div>'; // form_grid
		
		html += '</div>'; // box_content
		html += '</div>'; // box
		
		// revision history
		html += '<div class="box" id="d_rh_revisions">';
			html += '<div class="box_title">';
				html += 'Revision History';
			html += '</div>';
			html += '<div class="box_content table">';
				html += '<div class="loading_container"><div class="loading"></div></div>';
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		this.div.html( html );
		
		// MultiSelect.init( this.div.find('#fe_s_tags') );
		SingleSelect.init( this.div.find('#fe_rh_id, #fe_rh_username, #fe_rh_date, #fe_rh_sort') );
		// $('.header_search_widget').hide();
		
		this.div.find('#fe_rh_id, #fe_rh_username, #fe_rh_date, #fe_rh_sort').on('change', function() {
			self.revHistNavSearch();
		});
		
		this.fetchRevHistory();
	}
	
	getRevHistSearchArgs() {
		// get form values, return search args object
		var self = this;
		var args = {};
		
		['id', 'username', 'date'].forEach( function(key) {
			var value = self.div.find('#fe_rh_' + key).val();
			if (value) args[key] = value;
		} );
		
		var sort = this.div.find('#fe_rh_sort').val();
		if (sort != 'date_desc') args.sort = sort;
		
		if (!num_keys(args)) return null;
		
		return args;
	}
	
	revHistNavSearch() {
		// convert form into query and redirect
		app.clearError();
		
		var args = this.getRevHistSearchArgs();
		if (!args) {
			Nav.go( this.selfNav({ sub: 'history' }) );
			return;
		}
		
		args.sub = 'history';
		Nav.go( this.selfNav(args) );
	}
	
	getRevHistSearchQuery(args) {
		// construct actual unbase simple query syntax
		var self = this;
		var query = '';
		var keywords = [];
		
		if (args.id) keywords.push( args.id );
		if (args.username) keywords.push( args.username.replace(/\W/g, '_') );
		if (keywords.length) query += ' keywords:' + keywords.join(' '); // AND
		
		if (args.date) {
			query += ' ' + this.getDateRangeQuery('date', args.date);
		}
		
		return query.trim();
	}
	
	fetchRevHistory() {
		// actually perform the search
		var args = this.args;
		var query = this.getRevHistSearchQuery(args);
		
		// compose search query
		var sopts = {
			type: this.revHistOpts.activityType,
			query: query,
			offset: args.offset || 0,
			limit: config.items_per_page + 1 // for diff'ing across pages
		};
		
		switch (args.sort) {
			case 'date_asc':
				sopts.sort_by = '_id'; 
				sopts.sort_dir = 1;
			break;
			
			case 'date_desc':
				sopts.sort_by = '_id'; 
				sopts.sort_dir = -1;
			break;
		} // sort
		
		app.api.get( 'app/search_revision_history', sopts, this.receiveRevHistory.bind(this) );
	}
	
	receiveRevHistory(resp) {
		// show revision history and add links to detail diff dialogs
		var self = this;
		var args = this.args;
		var $cont = this.div.find('#d_rh_revisions');
		var html = '';
		
		if (!this.active) return; // sanity
		
		// massage results for diff'ing across pages
		// revisions always contains a shallow copy (which may have limit+1 items)
		// resp.rows will be chopped to exactly limit, for display
		this.revisions = [...resp.rows];
		if (resp.rows.length > config.alt_items_per_page) resp.rows.pop();
		
		var grid_args = {
			resp: resp,
			cols: ['Revision', 'Description', 'User', 'Date/Time', 'Actions'],
			data_type: 'item',
			offset: args.offset || 0,
			limit: config.items_per_page,
			class: 'data_grid event_revision_grid',
			pagination_link: '$P().revHistNav',
			primary: true
		};
		
		html += this.getPaginatedGrid( grid_args, function(item, idx) {
			// figure out icon first
			if (!item.action) item.action = 'unknown';
			
			var item_type = '';
			for (var key in config.ui.activity_types) {
				var regexp = new RegExp(key);
				if (item.action.match(regexp)) {
					item_type = config.ui.activity_types[key];
					break;
				}
			}
			item._type = item_type;
			
			// compose nice description
			var desc = item.description;
			var actions = [];
			var click = '';
			var nice_rev = 'n/a';
			
			// description template
			var template = config.ui.activity_descriptions[item.action];
			if (template) desc = substitute(template, item, false);
			else if (!desc) desc = '(No description provided)';
			item._desc = desc;
			
			var obj = item[ self.revHistOpts.itemKey ] || null;
			
			if (obj) {
				click = `$P().showRevHistActionReport(${idx})`;
				actions.push(`<button class="link" onClick="${click}"><b>Details...</b></button>`);
			}
			
			if (click) {
				desc = `<a class="link" onClick="${click}">${desc}</a>`;
				if (obj.revision) {
					nice_rev = `<button class="link" onClick="${click}"><i class="mdi mdi-file-compare">&nbsp;</i><b>${obj.revision}</b></button>`;
				}
			}
			
			return [
				nice_rev,
				'<i class="mdi mdi-' + item_type.icon + '">&nbsp;</i>' + desc + '',
				'' + self.getNiceUser(item.username, true) + '',
				'' + self.getRelativeDateTime( item.epoch ) + '',
				'' + actions.join(' | ') + ''
			];
		}); // getPaginatedGrid
		
		$cont.find('> .box_content').html( html );
	}
	
	revHistNav(offset) {
		// paginate through revision history
		this.args.offset = offset;
		this.div.find('#d_rh_revisions > .box_content').addClass('loading');
		this.fetchRevHistory();
	}
	
	showRevHistActionReport(idx) {
		// pop dialog for any action
		var item = this.revisions[idx];
		var template = config.ui.activity_descriptions[item.action];
		
		var obj_key = this.revHistOpts.itemKey;
		var obj = item[ obj_key ];
		var all_objs = app[ this.revHistOpts.activityType ];
		var is_cur_rev = false;
		
		if (all_objs) {
			var latest_obj = find_object( all_objs, { id: obj.id } );
			if (latest_obj && (latest_obj.revision === obj.revision)) is_cur_rev = true;
		}
		
		// massage a title out of description template (ugh)
		var title = template.replace(/\:\s+.+$/, '').replace(/\s+\(.+$/, '');
		var btn = '<div class="button danger" onClick="$P().prepRevHistRollback(' + idx + ')"><i class="mdi mdi-undo-variant">&nbsp;</i>Rollback...</div>';
		if (is_cur_rev) btn = '&nbsp;';
		if (obj_key.match(/^(secret|bucket)$/)) btn = '&nbsp;';
		var md = '';
		
		// summary
		md += "### Summary\n\n";
		md += '- **Description:** <i class="mdi mdi-' + item._type.icon + '"></i>' + item._desc + "\n";
		md += '- **Date/Time:** ' + this.getRelativeDateTime(item.epoch).replace(/\&nbsp\;/g, '') + "\n";
		md += '- **User:** ' + this.getNiceUser(item.username, true) + "\n";
		md += '- **Revision:** <i class="mdi mdi-file-compare"></i>' + (obj.revision || 'n/a') + (is_cur_rev ? ' (Current)' : '') + "\n";
		
		// find prev rev for diff'ing
		var prev_rev = this.revisions.find( function(rev) {
			return rev[obj_key] && rev[obj_key].id && (rev[obj_key].id === obj.id) && rev[obj_key].revision && (rev[obj_key].revision === obj.revision - 1);
		} );
		
		if (prev_rev) {
			// include diff in markdown
			var old_obj = copy_object( prev_rev[obj_key] );
			delete old_obj.revision;
			delete old_obj.modified;
			delete old_obj.sort_order;
			
			var new_obj = copy_object( obj );
			delete new_obj.revision;
			delete new_obj.modified;
			delete new_obj.sort_order;
			
			var diff_html = this.getDiffHTML( old_obj, new_obj ) || '(No changes)';
			md += "\n### Diff to Previous\n\n";
			md += '<div class="diff_content">' + diff_html + '</div>' + "\n";
		}
		
		// the thing itself
		md += "\n### " + toTitleCase(obj_key.replace(/_/g, ' ')) + " JSON\n\n";
		md += '```json' + "\n";
		md += JSON.stringify( obj, null, "\t" ) + "\n";
		md += '```' + "\n";
		
		this.viewMarkdownAuto( title, md, btn );
	}
	
	prepRevHistRollback(idx) {
		// prep a rollback to specified revision
		var item = this.revisions[idx];
		var obj_key = this.revHistOpts.itemKey;
		var obj = item[ obj_key ];
		CodeEditor.hide();
		Dialog.hide();
		
		this.rollbackData = obj;
		Nav.go( this.revHistOpts.editPageID + '?sub=edit&id=' + obj.id + '&rollback=1');
	}
	
	cleanupRevHistory() {
		// call on page deactivate
		delete this.revisions;
		delete this.revHistOpts;
	}
	
	showExportOptions(opts) {
		// show dialog with export and api tool options
		var self = this;
		var title = 'Export ' + opts.name;
		var html = '';
		
		// make copy so we can prune unnecessary props
		opts.data = deep_copy_object(opts.data);
		delete opts.data.created;
		delete opts.data.modified;
		delete opts.data.revision;
		delete opts.data.sort_order;
		delete opts.data.username;
		
		this._temp_export = opts;
		
		var md = '';
		md += `Please choose how you would like to export the ${opts.name}'s JSON data.` + "\n";
		md += "\n```json\n" + JSON.stringify(opts.data, null, "\t") + "\n```\n";
		
		html += '<div class="code_viewer scroll_shadows">';
		html += '<div class="markdown-body">';
		
		html += marked.parse(md, config.ui.marked_config);
		
		html += '</div>'; // markdown-body
		html += '</div>'; // code_viewer
		
		var buttons_html = "";
		buttons_html += '<div class="button mobile_collapse" onClick="Dialog.hide()"><i class="mdi mdi-close-circle-outline">&nbsp;</i><span>Cancel</span></div>';
		buttons_html += '<div class="button mobile_collapse" onClick="$P().copyExportToClipboard()"><i class="mdi mdi-clipboard-text-outline">&nbsp;</i><span>Copy to Clipboard</span></div>';
		// buttons_html += '<div class="button secondary mobile_collapse" onClick="$P().copyExportToAPITool()"><i class="mdi mdi-send">&nbsp;</i><span>Copy to API Tool...</span></div>';
		buttons_html += '<div class="button primary" onClick="Dialog.confirm_click(true)"><i class="mdi mdi-cloud-download-outline">&nbsp;</i>Download File</div>';
		
		Dialog.showSimpleDialog(title, html, buttons_html);
		
		// special mode for key capture
		Dialog.active = 'confirmation';
		Dialog.confirm_callback = function(result) { 
			if (result) self.copyExportToFile();
		};
		Dialog.onHide = function() {
			delete self._temp_export;
		};
		
		this.highlightCodeBlocks('#dialog .markdown-body');
	}
	
	copyExportToClipboard() {
		// copy export data as pretty-printed JSON to the clipboard
		var opts = this._temp_export;
		var payload = JSON.stringify(opts.data, null, "\t") + "\n";
		copyToClipboard(payload);
		app.showMessage('info', `The ${opts.name} JSON was copied to your clipboard.`);
	}
	
	copyExportToAPITool() {
		// copy the export data over to the API tool
		var opts = this._temp_export;
		// FUTURE: this
		Dialog.hide();
		Nav.go('APITool?import=1');
	}
	
	copyExportToFile() {
		// download export as file (which can then be re-uploaded to create/replace)
		var opts = this._temp_export;
		var json = {
			type: 'xypdf',
			description: "xyOps Portable Data Object",
			version: "1.0",
			xyops: app.version,
			items: [{ // FUTURE: Support multiple
				type: opts.dataType,
				data: opts.data
			}]
		};
		var payload = JSON.stringify(json, null, "\t") + "\n";
		var filename = 'xyops-' + opts.dataType + '-' + opts.data.id + '.json';
		var blob = new Blob([payload], { type: "application/json" });
		var url = URL.createObjectURL(blob);
		
		// create temp link element
		var a = document.createElement("a");
		a.href = url;
		a.download = filename;
		
		// click it, the remove it
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		
		// cleanup
		URL.revokeObjectURL(url);
		Dialog.hide();
	}
	
	doFileImportPrompt() {
		// show file selection dialog
		var self = this;
		var $file = $('#fe_file_import');
		if ($file.length) $file.remove();
		$file = $('<input type="file" id="fe_file_import" accept=".json,.gz" style="display:none">').appendTo('body');
		
		$file.on('change', function() {
			if (this.files && this.files.length) self.doPrepImportFile( this.files[0] );
			$file.remove();
		});
		
		$file[0].click();
	}
	
	doPrepImportFile(file) {
		// start importing a file from a upload or drop
		var self = this;
		
		var hasEnabledTriggers = function(event) {
			return (event.triggers || []).find( function(trigger) {
				if (!trigger.enabled) return false;
				return !!trigger.type.match(/^(schedule|interval|single|startup|keyboard|activity)$/);
			} );
		};
		
		var doImportSingle = function(json) {
			// prompt user to confirm importing a single item
			var item = json.items[0];
			
			var opts = config.ui.data_types[ item.type ];
			if (!opts) return app.doError("Unknown Data Type: " + item.type);
			
			// security note: this check is only for client-side UX -- API access is checked on the server as well
			// but it's better to bail out here vs. get into a "partial success" situation.
			if (!app.hasPrivilege( 'create_' + opts.list )) return app.doError(`You do not have the necessary privileges required to import this file.`);
			
			var all_objs = app[ opts.list ];
			
			// cleanup
			var obj = item.data;
			delete obj.created;
			delete obj.modified;
			delete obj.revision;
			delete obj.sort_order;
			obj.username = app.username;
			
			var thing = ucfirst(opts.name);
			var title = 'Import ' + opts.name;
			var do_replace = false;
			var prefix = opts.name.match(/^[aeiou]/i) ? 'an' : 'a';
			
			var md = '';
			md += `You are about to import ${prefix} ${opts.name} from an uploaded file.  Please confirm the data is from a trusted source, and is what you expect:` + "\n";
			
			if (find_object(all_objs, { id: obj.id })) {
				do_replace = true;
				md += "\n" + `> [!WARNING]\n> This ${opts.name} already exists in the xyOps database.  If you proceed, it will be **replaced** with the uploaded version.` + "\n";
			}
			if (hasEnabledTriggers(obj)) {
				md += "\n" + `> [!IMPORTANT]\n> The ${opts.name} you are importing has **active triggers**.  If you proceed, it may **automatically run** sometime in the future.` + "\n";
			}
			
			var pruned_new_obj = { ...obj };
			if (opts.name == 'plugin') delete pruned_new_obj.script;
			
			md += `\n### ${thing} JSON:\n`;
			md += "\n```json\n" + JSON.stringify(pruned_new_obj, null, "\t") + "\n```\n";
			
			if ((opts.name == 'plugin') && obj.command && obj.script) {
				md += `\n### ${thing} Script:\n`;
				var lang = app.getLangFromBinary(obj.command) || '';
				md += "\n```" + lang + "\n" + obj.script.trim() + "\n```\n";
			}
			
			var html = '';
			html += '<div class="code_viewer scroll_shadows">';
			html += '<div class="markdown-body">';
			
			html += marked.parse(md, config.ui.marked_config);
			
			html += '</div>'; // markdown-body
			html += '</div>'; // code_viewer
			
			var buttons_html = "";
			buttons_html += '<div class="button mobile_collapse" onClick="Dialog.hide()"><i class="mdi mdi-close-circle-outline">&nbsp;</i><span>Cancel</span></div>';
			buttons_html += '<div class="button delete" onClick="Dialog.confirm_click(true)"><i class="mdi mdi-cloud-upload-outline">&nbsp;</i>Confirm Import</div>';
			
			Dialog.showSimpleDialog('<span class="danger">' + title + '</span>', html, buttons_html);
			
			// special mode for key capture
			Dialog.active = 'editor';
			Dialog.confirm_callback = function(result) { 
				if (!result) return;
				Dialog.hide();
				
				var api_name = do_replace ? 'app/update' : 'app/create';
				api_name += '_' + item.type;
				
				Dialog.showProgress( 1.0, "Importing " + opts.name + "..." );
				
				app.api.post( api_name, obj, function(resp) {
					Dialog.hideProgress();
					app.cacheBust = hires_time_now();
					app.showMessage('success', `The ${opts.name} was imported successfully.`);
					Nav.go( opts.page );
				} ); // api.post
			};
			
			self.highlightCodeBlocks('#dialog .markdown-body');
		}; // doImportSingle
		
		var doImportMultiple = function(json) {
			// prompt user to confirm importing multiple items
			var items = json.items;
			var title = 'Import Multiple Items';
			var do_replace = false;
			var schedule_warning = false;
			
			var md = '';
			md += `You are about to import multiple items from an uploaded file:\n\n`;
			
			if (!items.every( function(item) {
				var opts = config.ui.data_types[ item.type ];
				
				// note: doError returns null, so they bail out of every() loop here
				if (!opts) return app.doError("Unknown Data Type: " + item.type);
				if (!app.hasPrivilege( 'create_' + opts.list )) return app.doError(`You do not have the necessary privileges required to import this file.`);
				
				// cleanup
				var obj = item.data;
				delete obj.created;
				delete obj.modified;
				delete obj.revision;
				delete obj.sort_order;
				obj.username = app.username;
				
				if ((item.type == 'event') && (obj.type == 'workflow')) md += `- **Workflow**: "${obj.title}"`;
				else md += `- **${toTitleCase(opts.name)}**: "${obj.title}"`;
				
				var all_objs = app[ opts.list ];
				if (find_object(all_objs, { id: obj.id })) {
					md += ` *(Replace)*`;
					do_replace = true;
					item.replace = true;
				}
				if (hasEnabledTriggers(obj)) schedule_warning = true;
				
				md += "\n";
				
				return true;
			} )) return;
			
			if (do_replace) {
				md += "\n" + `> [!WARNING]\n> One or more items already exist in the xyOps database.  If you proceed, they will be **replaced** with the uploaded versions.` + "\n";
			}
			if (schedule_warning) {
				md += "\n" + `> [!IMPORTANT]\n> One or more events or workflows have **active triggers**.  If you proceed, they may **automatically run** sometime in the future.` + "\n";
			}
			
			md += `\nPlease confirm the data is from a trusted source, and is what you expect:` + "\n";
			
			md += "\n```json\n" + JSON.stringify(items, null, "\t") + "\n```\n";
			
			var html = '';
			html += '<div class="code_viewer scroll_shadows">';
			html += '<div class="markdown-body">';
			
			html += marked.parse(md, config.ui.marked_config);
			
			html += '</div>'; // markdown-body
			html += '</div>'; // code_viewer
			
			var buttons_html = "";
			buttons_html += '<div class="button mobile_collapse" onClick="Dialog.hide()"><i class="mdi mdi-close-circle-outline">&nbsp;</i><span>Cancel</span></div>';
			buttons_html += '<div class="button delete" onClick="Dialog.confirm_click(true)"><i class="mdi mdi-cloud-upload-outline">&nbsp;</i>Confirm Import</div>';
			
			Dialog.showSimpleDialog('<span class="danger">' + title + '</span>', html, buttons_html);
			
			// special mode for key capture
			Dialog.active = 'editor';
			Dialog.confirm_callback = function(result) { 
				if (!result) return;
				Dialog.hide();
				Dialog.showProgress( 1.0, "Importing " + items.length + " items..." );
				
				// first item dictates where user lands after import completes
				var opts = config.ui.data_types[ items[0].type ];
				
				var finish = function() {
					// import completed
					Dialog.hideProgress();
					app.cacheBust = hires_time_now();
					app.showMessage('success', `All items were imported successfully.`);
					Nav.go( opts.page );
				};
				
				var importNextItem = function() {
					// pop 1 item, import it, and recurse until done
					var item = items.pop();
					if (!item) return finish();
					
					var api_name = item.replace ? 'app/update' : 'app/create';
					api_name += '_' + item.type;
					
					app.api.post( api_name, item.data, importNextItem );
				}; // importNextItem
				
				importNextItem();
			}; // confirm_callback
			
			self.highlightCodeBlocks('#dialog .markdown-body');
		}; // doImportMultiple
		
		var processImportText = function(text) {
			var json = null;
			try { json = JSON.parse(text); } 
			catch (err) { return app.doError("Failed to parse JSON in uploaded file: " + err); }
			
			if (!json.version || (json.version !== '1.0') || !json.type || (json.type !== 'xypdf') || !json.items || !json.items[0]) {
				return app.doError("Unknown Format: Uploaded file is not an xyOps Portable Data Object.");
			}
			if (json.xyops && (get_int_version(json.xyops) > get_int_version(app.version))) {
				return app.doError(`Unsupported Version: This import requires xyOps v${json.xyops} or higher.`);
			}
			
			if (json.items.length > 1) doImportMultiple(json);
			else doImportSingle(json);
		}; // processImportText
		
		if (file.name.match(/\.json\.gz$/i)) {
			// gunzip file
			var stream = file.stream().pipeThrough( new DecompressionStream('gzip') );
			new Response(stream).text().then( processImportText ).catch( function(err) {
				app.doError("Failed to decompress gzip file: " + err);
			});
		}
		else {
			// plain text file
			file.text().then( processImportText ).catch( function(err) {
				app.doError("Failed to read uploaded file: " + err);
			});
		}
	}
	
	// Chart Size Selector
	
	getChartSizeSelector(pref_key = 'chart_size') {
		// get chart title widget menu selector
		return '<div class="box_title_widget" style="overflow:visible; min-width:100px; max-width:200px; font-size:13px;">' + this.getFormMenuSingle({
			class: 'sel_chart_size',
			title: 'Select chart size',
			options: [
				{ id: 'small', title: 'Small', icon: 'view-module-outline' },
				{ id: 'medium', title: 'Medium', icon: 'view-grid-outline' },
				{ id: 'large', title: 'Large', icon: 'view-agenda-outline' }
			],
			value: app.getPref(pref_key) || 'medium',
			onChange: '$P().applyChartSize(this)',
			'data-shrinkwrap': 1,
			'data-compact': 1,
			'data-prefkey': pref_key
		}) + '</div>';
	}
	
	applyChartSize(elem) {
		// set new chart size
		var $elem = $(elem);
		var size = $elem.val();
		var pref_key = $elem.data('prefkey');
		$elem.closest('div.box').find('div.chart_grid_horiz').removeClass(['small', 'medium', 'large']).addClass(size);
		ChartManager.charts.forEach( function(chart) { chart.dirty = true; } );
		ChartManager.check();
		app.setPref(pref_key, size);
	}
	
	// Upcoming Jobs
	
	getUpcomingJobs(events) {
		// predict and render upcoming jobs
		var self = this;
		if (!events) events = app.events;
		
		var opts = {
			events: events,
			duration: 86400 * 32,
			burn: 16,
			max: 1000,
			progress: null,
			callback: function(jobs) {
				self.upcomingJobs = jobs;
				self.renderUpcomingJobs();
			}
		};
		this.predictUpcomingJobs(opts);
	}
	
	renderUpcomingJobs() {
		// got jobs from prediction engine, so render them!
		var self = this;
		var html = '';
		
		// make sure page is still active (API may be slow)
		if (!this.active) return;
		if (!this.upcomingJobs) return;
		if (!this.upcomingOffset) this.upcomingOffset = 0;
		
		var grid_args = {
			resp: {
				rows: this.upcomingJobs.slice( this.upcomingOffset, this.upcomingOffset + config.alt_items_per_page ),
				list: { length: this.upcomingJobs.length }
			},
			cols: ['Event', 'Category', 'Targets', 'Source', 'Triggers', 'Scheduled Time', 'Countdown', 'Actions'],
			data_type: 'job',
			offset: this.upcomingOffset,
			limit: config.alt_items_per_page,
			class: 'data_grid dash_job_upcoming_grid',
			pagination_link: '$P().jobUpcomingNav'
		};
		
		html += this.getPaginatedGrid( grid_args, function(job, idx) {
			var type_info = find_object( config.ui.event_trigger_type_menu, { id: job.type } ) || { title: "Scheduler", icon: 'update' };
			var nice_source = `<i class="mdi mdi-${type_info.icon}">&nbsp;</i>${type_info.title}`;
			var event = find_object( app.events, { id: job.event } ) || {};
			var precision = event.triggers ? find_object(event.triggers, { type: 'precision', enabled: true }) : null;
			var nice_date_time = '';
			var nice_countdown = '';
			var nice_skip = '';
			var nice_timing = summarize_event_timings(event);
			
			// take over source if plugin modifier
			if (job.plugin) {
				var plugin = find_object( app.plugins, { id: job.plugin } ) || { title: job.plugin };
				nice_source = `<i class="mdi mdi-${plugin.icon || 'power-plug'}">&nbsp;</i>${plugin.title}`;
			}
			
			// optionally vary date/time prediction display based on precision or interval
			var countdown = 0;
			
			if (precision && precision.seconds && precision.seconds.length) {
				job.seconds = precision.seconds;
			}
			
			if (job.seconds) {
				// precision or interval job
				nice_date_time = self.getRelativeDateTime( job.epoch + job.seconds[0], true );
				if (job.seconds.length > 1) nice_date_time += ' (+' + Math.floor(job.seconds.length - 1) + ')';
				countdown = Math.max( 60, Math.abs((job.epoch + job.seconds[0]) - app.epoch) );
			}
			else {
				// normal scheduled job
				nice_date_time = self.getRelativeDateTime( job.epoch );
				countdown = Math.max( 60, Math.abs(job.epoch - app.epoch) );
			}
			
			if (job.count) {
				if (job.count > 1000) nice_date_time += ' &times; 1000+';
				else nice_date_time += ' &times; ' + job.count;
			}
			
			nice_countdown = '<i class="mdi mdi-clock-outline">&nbsp;</i>' + get_text_from_seconds_round( countdown );
			nice_skip = app.hasPrivilege('edit_events') ? `<button class="link danger" onClick="$P().doSkipUpcomingJob(${idx})"><b>Skip Job...</b></button>` : '-';
			
			if (job.count) {
				if (job.epoch < app.epoch) nice_countdown = 'n/a';
			}
			
			var tds = [
				'<b>' + self.getNiceEvent(job.event, true, { icon: job.invisible ? 'selection-ellipse' : '' }) + '</b>',
				self.getNiceCategory(event.category, true),
				self.getNiceTargetList(event.targets),
				nice_source,
				nice_timing,
				nice_date_time,
				nice_countdown,
				nice_skip
			];
			
			if (event.category) {
				var category = find_object( app.categories, { id: event.category } );
				if (category && category.color) tds.className = 'clr_' + category.color;
			}
			
			return tds;
		} );
		
		this.div.find('#d_upcoming_jobs > .box_content').removeClass('loading').html(html);
		
		// fire hook for pages to intercept and render additional UI (i.e. event view page)
		if (this.onAfterRenderUpcomingJobs) this.onAfterRenderUpcomingJobs();
	}
	
	jobUpcomingNav(offset) {
		// user clicked on upcoming job pagination nav
		this.upcomingOffset = offset;
		this.div.find('#d_upcoming_jobs > .box_content').addClass('loading');
		this.renderUpcomingJobs();
	}
	
	doSkipUpcomingJob(idx) {
		// add blackout range for upcoming job
		var self = this;
		var job = this.upcomingJobs[idx];
		
		var event = find_object( app.events, { id: job.event } );
		if (!event) return app.doError("Event not found: " + job.event);
		
		var msg = 'Are you sure you want to skip the upcoming job at "' + this.getShortDateTimeText( job.epoch ) + '"?';
		
		switch (job.type) {
			case 'single': msg += '  Since this is a "Single Shot" trigger, it will simply be disabled.'; break;
			case 'schedule': msg += '  Since this is a scheduled trigger, a new "Blackout" range will be added to disable it.'; break;
			case 'interval': msg += '  Since this is an interval trigger, a new "Blackout" range will be added to disable it.'; break;
		}
		
		Dialog.confirmDanger( 'Skip Upcoming Job', msg, ['alert-decagram', 'Skip Job'], function(result) {
			if (!result) return;
			app.clearError();
			Dialog.showProgress( 1.0, "Skipping Job..." );
			
			var updates = { id: event.id };
			
			switch (job.type) {
				case 'single':
					delete_object( event.triggers, { type: 'single', enabled: true, epoch: job.epoch } );
				break;
				
				case 'schedule':
				case 'interval':
					var trigger = { type: 'blackout', enabled: true, start: job.epoch, end: job.epoch }; // Note: end is inclusive!
					
					if (event.workflow) {
						// need a matching node in the workflow map
						var node = { id: gen_workflow_id('n'), type: 'trigger', x: 0, y: 0 };
						trigger.id = node.id;
						
						// find schedule node to position ourselves next to
						var adj_trig = find_object( event.triggers, { type: 'schedule' } ) 
							|| find_object( event.triggers, { type: 'interval' } )
							|| event.triggers[0];
						
						if (adj_trig) {
							// find matching node for x/y
							var adj_node = find_object( event.workflow.nodes, { id: adj_trig.id } );
							if (adj_node) {
								var { left, top } = self.wfFindSpaceNear({ workflow: event.workflow, node: adj_node, type: 'trigger' });
								node.x = left;
								node.y = top;
							}
						}
						
						event.workflow.nodes.push(node);
					} // workflow
					
					event.triggers.push(trigger); 
				break;
			} // switch job.type
			
			updates.triggers = event.triggers;
			if (event.workflow) updates.workflow = event.workflow;
			
			app.api.post( 'app/update_event', updates, function(resp) {
				Dialog.hideProgress();
				app.showMessage('success', "The selected upcoming job will be skipped.");
				
				if (!self.active) return; // sanity
				
				self.upcomingJobs.splice( idx, 1 );
				self.renderUpcomingJobs();
				
				// fire hook for pages to intercept and render additional UI (i.e. event view page)
				if (self.onAfterSkipUpcomingJob) self.onAfterSkipUpcomingJob();
			} ); // api.post
		} ); // confirm
	}
	
	autoExpireUpcomingJobs() {
		// automatically remove upcoming jobs that upcame
		if (!this.upcomingJobs || !this.upcomingJobs.length) return;
		var recheck = [];
		
		while (this.upcomingJobs.length && (this.upcomingJobs[0].epoch <= app.epoch)) {
			var job = this.upcomingJobs.shift();
			if (job.count) recheck.unshift(job);
		}
		
		// handle jobs with a count (first mode)
		recheck.forEach( job => {
			job.count--;
			if (job.count) this.upcomingJobs.unshift(job);
		} );
	}
	
	wfFindSpaceNear(opts) {
		// find empty space near a wf node
		// opts: { workflow, node, type }
		var sizes = {
			// these have built-in padding
			trigger: { width: 85, height: 110 },
			limit: { width: 85, height: 110 },
			action: { width: 85, height: 110 },
			controller: { width: 150, height: 95 },
			event: { width: 300, height: 310 },
			job: { width: 300, height: 310 }
		};
		
		var adj_node_size = sizes[ opts.node.type ];
		var cx = opts.node.x + (adj_node_size.width / 2);
		var cy = opts.node.y + (adj_node_size.height / 2);
		var angle = 0;
		var distance = 50;
		
		var src_size = sizes[ opts.type ];
		var src_rect = { left: opts.node.x, top: opts.node.y, right: opts.node.x + src_size.width, bottom: opts.node.y + src_size.height };
		
		var rects = opts.workflow.nodes.filter( function(node) { return node.type.match(/^(trigger|limit|action|controller|event|job)$/); } ).map( function(node) {
			var size = sizes[ node.type ] || { width: 64, height: 64 };
			return { left: node.x, top: node.y, right: node.x + size.width, bottom: node.y + size.height };
		} );
		
		var rectInRect = function(a, b) {
			return !(
				a.right  <= b.left ||
				a.left   >= b.right ||
				a.bottom <= b.top ||
				a.top    >= b.bottom
			);
		};
		
		var collidesWithAny = function() {
			return rects.find( function(rect) {
				return rectInRect(rect, src_rect);
			} );
		};
		
		var decToRad = function(dec) { return dec * Math.PI / 180.0; };
		
		while (collidesWithAny()) {
			angle += 10;
			if (angle >= 360) { angle -= 360; distance += 20; }
			
			// these functions are not accurate at certain angles, hence the trickery:
			var temp_cos = ((angle == 90) || (angle == 270)) ? 0 : Math.cos( decToRad(angle) );
			var temp_sin = ((angle == 0) || (angle == 180)) ? 0 : Math.sin( decToRad(angle) );
			
			var x = Math.floor( cx + (temp_cos * distance) );
			var y = Math.floor( cy - (temp_sin * distance) );
			
			src_rect.left = x - Math.floor(src_size.width / 2);
			src_rect.top = y - Math.floor(src_size.height / 2);
			src_rect.right = src_rect.left + src_size.width;
			src_rect.bottom = src_rect.top + src_size.height;
		}
		
		return src_rect;
	}
	
	// Job History Day Graph
	
	setupJobHistoryDayGraph() {
		// fetch historical job stats and render as heatmap grid
		var self = this;
		var opts = {
			offset: -365,
			limit: 365,
			path: 'currentDay',
			key_prefix: 'job_',
			current_day: 1
		};
		
		if (this.event) opts.path += '.events.' + this.event.id;
		else if (this.server) opts.path += '.servers.' + this.server.id;
		else if (this.group) opts.path += '.groups.' + this.group.id;
		else if (this.category) opts.path += '.categories.' + this.category.id;
		else if (this.plugin) opts.path += '.plugins.' + this.plugin.id;
		else opts.path += '.transactions';
		
		app.api.get( 'app/search_stat_history', opts, this.receiveJobHistoryDayGraph.bind(this) );
	}
	
	getJobHistoryDaySwatch(day, epoch) {
		// get HTML for single day history swatch (grid unit)
		var html = '';
		var day_code = yyyy_mm_dd(epoch);
		var nice_date = this.formatDate(epoch, { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' });
		
		if (day && day.data && day.data.job_complete) {
			var data = deep_copy_object( day.data );
			var tooltip = nice_date + ": ";
			var groups = [];
			
			// job_error means "ALL" errors (it is incremented even if job_warning, job_critical or job_abort also fired)
			// so let's adjust the "error" count for the purpose of displaying all stats in relation
			if (!data.job_error) data.job_error = 0;
			if (data.job_warning) data.job_error -= data.job_warning;
			if (data.job_critical) data.job_error -= data.job_critical;
			if (data.job_abort) data.job_error -= data.job_abort;
			data.job_error = Math.max(0, data.job_error); // sanity
			
			if (data.job_success) groups.push({ color: 'var(--green)', text: commify(data.job_success) + pluralize(' job', data.job_success) + ' succeeded' });
			if (data.job_error) groups.push({ color: 'var(--red)', text: commify(data.job_error) + pluralize(' job', data.job_error) + ' failed' });
			if (data.job_warning) groups.push({ color: 'var(--yellow)', text: commify(data.job_warning) + pluralize(' job', data.job_warning) + ' warned' });
			if (data.job_critical) groups.push({ color: 'var(--purple)', text: commify(data.job_critical) + pluralize(' job', data.job_critical) + ' critical' });
			if (data.job_abort) groups.push({ color: 'var(--gray)', text: commify(data.job_abort) + pluralize(' job', data.job_abort) + ' aborted' });
			
			tooltip += groups.map( function(group) { return group.text; } ).join(', ');
			
			// compute gradient based on groups
			var pct_jump = 100 / groups.length;
			var grad = 'linear-gradient(to bottom right';
			
			groups.forEach( function(group, idx) {
				var start_pct = short_float( idx * pct_jump );
				var end_pct = short_float( (idx + 1) * pct_jump );
				if (end_pct >= 99) end_pct = 100;
				grad += `, ${group.color} ${start_pct}%, ${group.color} ${end_pct}%`;
			} );
			
			grad += ');';
			
			// search link
			var alt_code = day_code.replace(/\//g, '-');
			var url = `#Search?date=custom&start=${alt_code}&end=${alt_code}`;
			if (this.event) url += '&event=' + this.event.id;
			else if (this.server) url += '&server=' + this.server.id;
			else if (this.group) url += '&groups=' + this.group.id;
			else if (this.category) url += '&category=' + this.category.id;
			else if (this.plugin) url += '&plugin=' + this.plugin.id;
			
			html += `<div style="background:${grad}" data-date="${day_code}" onClick="Nav.go('${url}')" title="${tooltip}"></div>`;
		}
		else html += `<div class="empty" data-date="${day_code}" data-epoch="${epoch}" title="No data for ${nice_date}"></div>`;
		
		return html;
	}
	
	receiveJobHistoryDayGraph(resp) {
		// receive stats to render into heatmap
		// resp: { code, items, list }
		// items: { epoch, date, data }
		var self = this;
		var days = {};
		var html = '';
		
		if (!this.active) return; // sanity
		
		// index all days by YYYY-MM-DD
		resp.items.forEach( function(item) {
			days[ item.date ] = item;
		} );
		
		// find start date, which must be a sunday
		var noon_today = normalize_time( time_now(), { hour:12, min:0, sec:0 } );
		var last_year = noon_today - (86400 * 365);
		var wday = (new Date(last_year * 1000)).getDay();
		var epoch = last_year - (wday * 86400);
		
		// header
		html += '<div class="data_grid_pagination">';
			html += '<div style="text-align:left">' + this.formatDate(epoch, { year: 'numeric', month: 'short' }) + '</div>';
			html += '<div style="text-align:center">' + this.formatDate(epoch + Math.floor(((noon_today - epoch) / 2)), { year: 'numeric', month: 'short' }) + '</div>';
			html += '<div style="text-align:right">' + this.formatDate(noon_today, { year: 'numeric', month: 'short' }) + '</div>';
		html += '</div>';
		
		// grid
		html += '<div class="job_day_graph">';
		
		while (epoch <= noon_today) {
			var day_code = yyyy_mm_dd(epoch);
			var day = days[ day_code ];
			html += this.getJobHistoryDaySwatch(day, epoch);
			epoch += 86400;
		} // foreach day
		
		html += '</div>';
		
		this.div.find('#d_job_day_graph').show().find('> .box_content').removeClass('loading').html(html);
	}
	
	updateJobHistoryDayGraph() {
		// update final swatch in job day history, based on current stats
		var day = { epoch: app.epoch, data: null };
		var day_code = yyyy_mm_dd(day.epoch);
		
		var $swatch = this.div.find('#d_job_day_graph .job_day_graph > div').last();
		if (!$swatch.length) return; // sanity
		if ($swatch.data('date') != day_code) {
			// day changed, need full refresh
			// FUTURE: if we implement paging in the day graph, then this needs to bail out if we're not looking at the current year
			this.setupJobHistoryDayGraph();
			return;
		}
		
		if (this.event) day.data = get_path( app.stats, 'currentDay.events.' + this.event.id );
		else if (this.server) day.data = get_path( app.stats, 'currentDay.servers.' + this.server.id );
		else if (this.group) day.data = get_path( app.stats, 'currentDay.groups.' + this.group.id );
		else if (this.category) day.data = get_path( app.stats, 'currentDay.categories.' + this.category.id );
		else if (this.plugin) day.data = get_path( app.stats, 'currentDay.plugins.' + this.plugin.id );
		else day.data = get_path( app.stats, 'currentDay.transactions' );
		
		var html = this.getJobHistoryDaySwatch(day, app.epoch);
		$swatch.replaceWith(html);
	}
	
	// Alert History Day Graph
	
	setupAlertHistoryDayGraph() {
		// fetch historical alert stats and render as heatmap grid
		var self = this;
		var opts = {
			offset: -365,
			limit: 365,
			path: 'currentDay',
			key_prefix: 'alert_',
			current_day: 1
		};
		
		if (this.alert && this.alert.alert) opts.path += '.alerts.' + this.alert.alert;
		else if (this.server) opts.path += '.servers.' + this.server.id;
		else if (this.group) opts.path += '.groups.' + this.group.id;
		else opts.path += '.transactions';
		
		app.api.get( 'app/search_stat_history', opts, this.receiveAlertHistoryDayGraph.bind(this) );
	}
	
	getAlertHistoryDaySwatch(day, epoch) {
		// get HTML for single day history swatch (grid unit)
		var html = '';
		var day_code = yyyy_mm_dd(epoch);
		var nice_date = this.formatDate(epoch, { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' });
		
		if (day && day.data) {
			var data = day.data;
			var num_alerts = data.alert_new || 0;
			var tooltip = nice_date + ": " + commify(num_alerts) + " " + pluralize('alert', num_alerts);
			
			var color = '';
			if (num_alerts > 8) color = 'purple';
			else if (num_alerts > 4) color = 'red';
			else if (num_alerts > 2) color = 'orange';
			else if (num_alerts > 0) color = 'yellow';
			else color = 'green';
			
			// search link
			var alt_code = day_code.replace(/\//g, '-');
			var url = `#Alerts?date=custom&start=${alt_code}&end=${alt_code}`;
			if (this.alert) url += '&alert=' + this.alert.id;
			else if (this.server) url += '&server=' + this.server.id;
			else if (this.group) url += '&groups=' + this.group.id;
			
			html += `<div style="background:var(--${color});" data-date="${day_code}" onClick="Nav.go('${url}')" title="${tooltip}"></div>`;
		}
		else {
			html += `<div class="empty" data-date="${day_code}" data-epoch="${epoch}" title="No data for ${nice_date}"></div>`;
		}
		
		return html;
	}
	
	receiveAlertHistoryDayGraph(resp) {
		// receive stats to render into heatmap
		// resp: { code, items, list }
		// items: { epoch, date, data }
		var self = this;
		var days = {};
		var html = '';
		
		if (!this.active) return; // sanity
		
		// index all days by YYYY-MM-DD
		resp.items.forEach( function(item) {
			days[ item.date ] = item;
		} );
		
		// find start date, which must be a sunday
		var noon_today = normalize_time( time_now(), { hour:12, min:0, sec:0 } );
		var last_year = noon_today - (86400 * 365);
		var wday = (new Date(last_year * 1000)).getDay();
		var epoch = last_year - (wday * 86400);
		
		// header
		html += '<div class="data_grid_pagination">';
			html += '<div style="text-align:left">' + this.formatDate(epoch, { year: 'numeric', month: 'short' }) + '</div>';
			html += '<div style="text-align:center">' + this.formatDate(epoch + Math.floor(((noon_today - epoch) / 2)), { year: 'numeric', month: 'short' }) + '</div>';
			html += '<div style="text-align:right">' + this.formatDate(noon_today, { year: 'numeric', month: 'short' }) + '</div>';
		html += '</div>';
		
		// grid
		html += '<div class="job_day_graph">';
		
		while (epoch <= noon_today) {
			var day_code = yyyy_mm_dd(epoch);
			var day = days[ day_code ];
			html += this.getAlertHistoryDaySwatch(day, epoch);
			epoch += 86400;
		} // foreach day
		
		html += '</div>';
		
		this.div.find('#d_alert_day_graph').show().find('> .box_content').removeClass('loading').html(html);
	}
	
	// Resource Limit Editor and Table:
	
	renderResLimitEditor() {
		// render res limit editor
		var dom_prefix = this.dom_prefix;
		var html = this.getResLimitTable();
		this.div.find('#d_' + dom_prefix + '_reslim_table').html( html ).buttonize();
	}
	
	getResLimitDisplayArgs(item) {
		// get nice title and description for resource limit
		var nice_title = '';
		var nice_desc = '';
		var short_desc = '';
		var icon = 'gauge';
		
		var window_names = {
			long: {
				"1": "second",
				"60": "minute",
				"3600": "hour",
				"86400": "day"
			},
			short: {
				"1": "sec",
				"60": "min",
				"3600": "hr",
				"86400": "day"
			}
		};
		
		switch (item.type) {
			case 'mem':
				nice_title = "Max Memory";
				nice_desc = get_text_from_bytes(item.amount) + " for " + get_text_from_seconds(item.duration, false, true);
				short_desc = get_text_from_bytes(item.amount);
				icon = 'memory';
			break;
			
			case 'cpu':
				nice_title = "Max CPU %";
				nice_desc = item.amount + "% for " + get_text_from_seconds(item.duration, false, true);
				short_desc = item.amount + '%';
				icon = 'chip';
			break;
			
			case 'log':
				nice_title = "Max Output";
				nice_desc = short_desc = get_text_from_bytes(item.amount);
				icon = 'file-remove-outline';
			break;
			
			case 'time':
				nice_title = "Max Time";
				nice_desc = get_text_from_seconds(item.duration, false, false);
				short_desc = get_text_from_seconds(item.duration, true, false);
				icon = 'timer-remove-outline';
			break;
			
			case 'job':
				nice_title = "Max Jobs";
				if (!item.amount) nice_desc = short_desc = "Unlimited";
				else {
					nice_desc = "Up to " + commify(item.amount) + " concurrent";
					short_desc = commify(item.amount) + ' ' + pluralize("job", item.amount);
					
					if (item.rate) {
						nice_desc += ", or " + this.getNiceDashNumber(item.rate) + " per " + window_names.long[item.window];
						short_desc += " or " + this.getNiceDashNumber(item.rate) + "/" + window_names.short[item.window];
					}
					else nice_desc += " " + pluralize("job", item.amount);
				}
				icon = 'traffic-light-outline';
			break;
			
			case 'retry':
				nice_title = "Max Retries";
				if (!item.amount) {
					nice_desc = "No retries will be attempted";
					short_desc = "None";
				}
				else {
					nice_desc = short_desc = "Up to " + commify(item.amount);
					if (item.duration) nice_desc += " (" + get_text_from_seconds(item.duration, false, true) + " delay)";
				}
				icon = 'redo-variant';
			break;
			
			case 'queue':
				nice_title = "Max Queue";
				if (!item.amount) {
					nice_desc = "No jobs allowed in queue";
					short_desc = "None";
				}
				else {
					nice_desc = "Up to " + commify(item.amount) + " " + pluralize("job", item.amount) + " allowed in queue";
					short_desc = commify(item.amount) + ' ' + pluralize("job", item.amount);
				}
				icon = 'tray-full';
			break;
			
			case 'file':
				nice_title = "Max Files";
				if (!item.amount) {
					nice_desc = "No files allowed";
					short_desc = "None";
				}
				else {
					nice_desc = "Up to " + commify(item.amount) + " " + pluralize("file", item.amount);
					if (item.size) nice_desc += " (" + get_text_from_bytes(item.size) + " total)";
					
					short_desc = commify(item.amount) + ' ' + pluralize("file", item.amount);
					if (item.size) short_desc += ", " + get_text_from_bytes(item.size);
				}
				icon = 'file-multiple-outline';
			break;
			
			case 'day':
				nice_title = "Max Daily";
				nice_desc = "Up to " + commify(item.amount) + " &ldquo;" + item.condition + "&rdquo; " + pluralize("condition", item.amount);
				short_desc = commify(item.amount) + " x " + item.condition;
				icon = 'calendar-cursor-outline';
			break;
			
			case 'tag':
				nice_title = "Max Tags";
				if (!item.amount) {
					nice_desc = "No tags allowed";
					short_desc = "None";
				}
				else {
					nice_desc = "Up to " + commify(item.amount) + " " + pluralize("tag", item.amount);
					short_desc = commify(item.amount) + ' ' + pluralize("tag", item.amount);
				}
				icon = 'tag-multiple-outline';
			break;
		} // switch item.type
		
		return { nice_title, nice_desc, short_desc, icon };
	}
	
	getResLimitTable() {
		// get html for resource limit table
		var self = this;
		var html = '';
		var rows = this.limits;
		var cols = ['<i class="mdi mdi-checkbox-marked-outline"></i>', 'Limit', 'Description', 'Actions'];
		var add_link = '<div class="button small secondary" onClick="$P().editResLimit(-1)"><i class="mdi mdi-plus-circle-outline">&nbsp;</i>New Limit...</div>';
		
		if (!rows.length) return add_link;
		
		var targs = {
			rows: rows,
			cols: cols,
			data_type: 'limit',
			class: 'data_grid c_limit_grid',
			empty_msg: add_link,
			grid_template_columns: '40px auto auto auto',
			always_append_empty_msg: true
		};
		
		html += this.getCompactGrid(targs, function(item, idx) {
			var actions = [];
			actions.push( '<button class="link" onClick="$P().editResLimit('+idx+')"><b>Edit</b></button>' );
			actions.push( '<button class="link danger" onClick="$P().deleteResLimit('+idx+')"><b>Delete</b></button>' );
			
			var { nice_title, nice_desc, icon } = self.getResLimitDisplayArgs(item);
			
			var tds = [
				'<div class="td_drag_handle" style="cursor:default">' + self.getFormCheckbox({
					checked: item.enabled,
					onChange: '$P().toggleResLimitEnabled(this,' + idx + ')'
				}) + '</div>',
				'<div class="td_big nowrap"><button class="link" onClick="$P().editResLimit('+idx+')"><i class="mdi mdi-' + icon + '"></i>' + nice_title + '</button></div>',
				'<div class="ellip">' + nice_desc + '</div>',
				actions.join(' | ')
			];
			
			if (!item.enabled) tds.className = 'disabled';
			return tds;
		} ); // getCompactGrid
		
		return html;
	}
	
	toggleResLimitEnabled(elem, idx) {
		// toggle res limit checkbox, actually do the enable/disable here, update row
		var item = this.limits[idx];
		item.enabled = !!$(elem).is(':checked');
		
		if (item.enabled) $(elem).closest('ul').removeClass('disabled');
		else $(elem).closest('ul').addClass('disabled');
		
		this.triggerEditChange();
	}
	
	editResLimit(idx) {
		// show dialog to select res limit for event
		// limit: { type, amount?, duration? }
		var self = this;
		var limit = (idx > -1) ? this.limits[idx] : null;
		var title = (idx > -1) ? "Editing Resource Limit" : "New Resource Limit";
		var btn = (idx > -1) ? ['check-circle', "Accept"] : ['plus-circle', "Add Limit"];
		
		if (!limit) {
			if (!find_object(this.limits, { type: 'job' })) limit = { type: 'job' };
			else if (!find_object(this.limits, { type: 'queue' })) limit = { type: 'queue' };
			else if (!find_object(this.limits, { type: 'retry' })) limit = { type: 'retry' };
			else if (!find_object(this.limits, { type: 'time' })) limit = { type: 'time' };
			else if (!find_object(this.limits, { type: 'log' })) limit = { type: 'log' };
			else if (!find_object(this.limits, { type: 'mem' })) limit = { type: 'mem' };
			else if (!find_object(this.limits, { type: 'cpu' })) limit = { type: 'cpu' };
			else if (!find_object(this.limits, { type: 'file' })) limit = { type: 'file' };
			else limit = { type: 'day' };
			limit.enabled = true;
		}
		
		this.showEditResLimitDialog({
			limit: limit,
			title: title,
			btn: btn,
			
			callback: function(limit) {
				// see if we need to add or replace
				if (idx == -1) self.limits.push(limit);
				
				self.triggerEditChange();
				self.renderResLimitEditor();
			}
		});
	}
	
	showEditResLimitDialog(opts) {
		// show dialog to select res limit
		var self = this;
		var { limit, title, btn, callback } = opts;
		
		var html = '<div class="dialog_box_content scroll maximize">';
		
		html += this.getFormRow({
			label: 'Status:',
			content: this.getFormCheckbox({
				id: 'fe_erl_enabled',
				label: 'Limit Enabled',
				checked: limit.enabled
			}),
			caption: 'Enable or disable the resource limit.'
		});
		
		html += this.getFormRow({
			label: 'Limit Type:',
			content: this.getFormMenuSingle({
				id: 'fe_erl_type',
				title: 'Select Limit Type',
				options: config.ui.limit_type_menu,
				value: limit.type
			}),
			caption: 'Select the desired limit type.'
		});
		
		html += this.getFormRow({
			id: 'd_erl_byte_amount',
			label: 'Amount:',
			content: this.getFormRelativeBytes({
				id: 'fe_erl_byte_amount',
				value: limit.amount || 0
			}),
			caption: 'Select the max byte amount for the limit.'
		});
		
		html += this.getFormRow({
			id: 'd_erl_raw_amount',
			label: 'Amount:',
			content: this.getFormText({
				id: 'fe_erl_raw_amount',
				type: 'number',
				spellcheck: 'false',
				maxlength: 32,
				min: 0,
				value: limit.amount || 0
			}),
			caption: '<span id="s_erl_raw_amount_cap"></span>'
		});
		
		html += this.getFormRow({
			id: 'd_erl_duration',
			label: 'Duration:',
			content: this.getFormRelativeTime({
				id: 'fe_erl_duration',
				value: limit.duration || 0
			}),
			caption: '<span id="s_erl_duration_cap"></span>'
		});
		
		// retry force
		html += this.getFormRow({
			id: 'd_erl_retry_force',
			label: 'Force:',
			content: this.getFormCheckbox({
				id: 'fe_erl_retry_force',
				label: 'Always Retry on Abort',
				checked: limit.force || false
			}),
			caption: 'Check this box to *always* retry the job, even it was manually aborted.'
		});
		
		// rate limit
		var window_units = [
			{ id: '1', title: 'Per Second' },
			{ id: '60', title: 'Per Minute' },
			{ id: '3600', title: 'Per Hour' },
			{ id: '86400', title: 'Per Day' }
		];
		html += this.getFormRow({
			id: 'd_erl_rate_limit',
			label: 'Rate Limit:',
			content: '<div class="form_row_duo">' + 
				'<div>' + this.getFormText({ id: 'fe_erl_rate_limit', type: 'number', min: 0, step: 1, value: limit.rate || 0 }) + '</div>' + 
				'<div>' + this.getFormMenu({ id: 'fe_erl_rate_window', options: window_units, value: limit.window || 1 }) + '</div>' + 
			'</div>',
			caption: 'Optionally set a rate limit to control the job throughput.  Set to `0` for unlimited.'
		});
		
		// cap key
		html += this.getFormRow({
			id: 'd_erl_cap_key',
			label: 'Shared Capacity Key:',
			content: this.getFormText({
				id: 'fe_erl_cap_key',
				class: 'monospace',
				spellcheck: 'false',
				maxlength: 32,
				min: 1,
				value: limit.cap_key || ''
			}),
			caption: 'Optionally set a shared capacity key, which allows multiple events and/or workflow nodes to share a common job concurrency and rate pool.  [Learn More](#Docs/limits/shared-capacity-key)'
		});
		
		// job weight
		html += this.getFormRow({
			id: 'd_erl_job_weight',
			label: 'Server Job Weight:',
			content: this.getFormText({
				id: 'fe_erl_job_weight',
				type: 'number',
				spellcheck: 'false',
				maxlength: 32,
				min: 1,
				value: limit.weight || 1
			}),
			caption: 'Optionally set a custom weight, which is used in the job server selection process.  For e.g. if a server has its max jobs set to `6`, and the job weight is `2`, then only 3 of these jobs may run concurrently on that server.'
		});
		
		// file attribs
		html += this.getFormRow({
			id: 'd_erl_file_size',
			label: 'Max File Size:',
			content: this.getFormRelativeBytes({
				id: 'fe_erl_file_size',
				value: limit.size || 0
			}),
			caption: 'Select the maximum allowed file size (total), or 0 for unlimited.'
		});
		
		html += this.getFormRow({
			id: 'd_erl_file_types',
			label: 'File Types:',
			content: this.getFormText({
				id: 'fe_erl_file_types',
				class: 'monospace',
				placeholder: '*',
				spellcheck: 'false',
				autocomplete: 'off',
				maxlength: 256,
				value: limit.accept || ''
			}),
			caption: 'Optionally limit the accepted file types to a list of file extensions, separated by commas.  The extensions should all begin with a period, and they are case insensitive.'
		});
		
		// tags
		html += this.getFormRow({
			id: 'd_erl_tags',
			label: 'Apply Tags:',
			content: this.getFormMenuMulti({
				id: 'fe_erl_tags',
				title: 'Select Tags',
				placeholder: 'None',
				options: app.tags,
				values: limit.tags || [],
				default_icon: 'tag-outline',
				// 'data-shrinkwrap': 1
			}),
			caption: 'Select which tags should be applied to the job when the limit is triggered.'
		});
		
		// email
		html += this.getFormRow({
			id: 'd_erl_users',
			label: 'Email Users:',
			content: this.getFormMenuMulti({
				id: 'fe_erl_users',
				title: 'Select Users',
				placeholder: 'None',
				options: app.users.map( function(user) {
					return { id: user.username, title: user.full_name, icon: user.icon || '' };
				} ),
				values: limit.users || [],
				default_icon: 'account',
				'data-hold': 1,
				'data-private': 1
				// 'data-shrinkwrap': 1
			}),
			caption: 'Select which users should be emailed when the limit is triggered.'
		});
		html += this.getFormRow({
			id: 'd_erl_email',
			label: 'Extra Recipients:',
			content: this.getFormText({
				id: 'fe_erl_email',
				// type: 'email',
				// multiple: 'multiple',
				spellcheck: 'false',
				autocomplete: 'off',
				maxlength: 8192,
				placeholder: 'email@sample.com',
				value: limit.email || '',
				'data-private': ''
			}),
			caption: 'Optionally enter one or more additional email addresses for the limit.'
		});
		
		// web hook
		html += this.getFormRow({
			id: 'd_erl_web_hook',
			label: 'Web Hook:',
			content: this.getFormMenuSingle({
				id: 'fe_erl_web_hook',
				title: 'Select Web Hook',
				options: [ ['', '(None)'] ].concat( app.web_hooks ),
				value: limit.web_hook || '',
				default_icon: 'webhook'
			}),
			caption: 'Optionally select a Web Hook to fire when the limit is triggered.'
		});
		html += this.getFormRow({
			id: 'd_erl_web_hook_text',
			label: 'Custom Text:',
			content: this.getFormTextarea({
				id: 'fe_erl_web_hook_text',
				rows: 3,
				class: 'monospace',
				autocomplete: 'off',
				maxlength: 8192,
				value: limit.text || ''
			}),
			caption: 'Optionally enter custom text to be appended to the end of the web hook system message.'
		});
		
		// day max
		html += this.getFormRow({
			id: 'd_erl_day_condition',
			label: 'Job Condition:',
			content: this.getFormMenuSingle({
				id: 'fe_erl_day_condition',
				title: 'Select Condition',
				options: config.ui.action_condition_menu.filter( function(item) { return item.id != 'continue'; } ),
				value: limit.condition || 'complete'
			}),
			caption: 'Select the desired job condition to track daily.'
		});
		html += this.getFormRow({
			id: 'd_erl_day_amount',
			label: 'Max Daily Amount:',
			content: this.getFormText({
				id: 'fe_erl_day_amount',
				type: 'number',
				spellcheck: 'false',
				maxlength: 32,
				min: 0,
				value: limit.amount || 0
			}),
			caption: 'Enter the maximum number of job conditions allowed per day.'
		});
		
		// additional actions (checkboxes)
		html += this.getFormRow({
			id: 'd_erl_actions',
			label: 'Additional Actions:',
			content: 
				'<div style="margin-top:3px;">' + this.getFormCheckbox({ id: 'fe_erl_snapshot', label: 'Snapshot Server', checked: !!limit.snapshot }) + '</div>' + 
				'<div style="margin-top:8px;">' + this.getFormCheckbox({ id: 'fe_erl_abort', label: 'Abort Job', checked: !!limit.abort }) + '</div>',
			caption: 'Optionally take a server snapshot and/or abort the job when the limit is triggered.'
		});
		
		html += '</div>';
		Dialog.confirm( title, html, btn, function(result) {
			if (!result) return;
			
			limit.enabled = $('#fe_erl_enabled').is(':checked');
			limit.type = $('#fe_erl_type').val();
			delete limit.amount;
			delete limit.duration;
			delete limit.accept;
			delete limit.condition;
			delete limit.force;
			
			if (limit.type.match(/^(time|mem|cpu|log)$/)) {
				limit.tags = $('#fe_erl_tags').val();
				limit.users = $('#fe_erl_users').val();
				limit.email = $('#fe_erl_email').val();
				limit.web_hook = $('#fe_erl_web_hook').val();
				limit.text = $('#fe_erl_web_hook_text').val().trim();
				limit.snapshot = $('#fe_erl_snapshot').is(':checked');
				limit.abort = $('#fe_erl_abort').is(':checked');
			}
			
			switch (limit.type) {
				case 'time':
					limit.duration = parseInt( $('#fe_erl_duration').val() );
				break;
				
				case 'mem':
					limit.amount = parseInt( $('#fe_erl_byte_amount').val() );
					limit.duration = parseInt( $('#fe_erl_duration').val() );
				break;
				
				case 'cpu':
					limit.amount = parseInt( $('#fe_erl_raw_amount').val() );
					limit.duration = parseInt( $('#fe_erl_duration').val() );
				break;
				
				case 'log':
					limit.amount = parseInt( $('#fe_erl_byte_amount').val() );
				break;
				
				case 'job':
					limit.amount = parseInt( $('#fe_erl_raw_amount').val() ) || 1;
					limit.weight = parseInt( $('#fe_erl_job_weight').val() );
					limit.cap_key = $('#fe_erl_cap_key').val().toLowerCase().trim().replace(/\s+/g, '-').replace(/[^\w\-]+/g, '').substring(0, 32);
					if (!limit.cap_key) delete limit.cap_key;
					limit.rate = parseInt( $('#fe_erl_rate_limit').val() ) || 0;
					limit.window = parseInt( $('#fe_erl_rate_window').val() ) || 1;
				break;
				
				case 'retry':
					limit.amount = parseInt( $('#fe_erl_raw_amount').val() );
					limit.duration = parseInt( $('#fe_erl_duration').val() );
					limit.force = $('#fe_erl_retry_force').is(':checked');
				break;
				
				case 'queue':
					limit.amount = parseInt( $('#fe_erl_raw_amount').val() );
					limit.duration = parseInt( $('#fe_erl_duration').val() );
				break;
				
				case 'file':
					limit.amount = parseInt( $('#fe_erl_raw_amount').val() );
					limit.size = parseInt( $('#fe_erl_file_size').val() );
					limit.accept = $('#fe_erl_file_types').val().replace(/[^\w\s\-\.\,]+/g, '').trim().toLowerCase();
				break;
				
				case 'day':
					limit.condition = $('#fe_erl_day_condition').val();
					limit.amount = parseInt( $('#fe_erl_day_amount').val() );
				break;
				
				case 'tag':
					limit.amount = parseInt( $('#fe_erl_raw_amount').val() );
				break;
			} // switch limit.type
			
			Dialog.hide();
			callback(limit);
		} ); // Dialog.confirm
		
		var change_limit_type = function(new_type) {
			$('#d_erl_byte_amount, #d_erl_raw_amount, #d_erl_duration, #d_erl_retry_force, #d_erl_job_weight, #d_erl_rate_limit, #d_erl_cap_key, #d_erl_file_size, #d_erl_file_types, #d_erl_tags, #d_erl_users, #d_erl_email, #d_erl_web_hook, #d_erl_web_hook_text, #d_erl_day_condition, #d_erl_day_amount, #d_erl_actions').hide();
			
			if (new_type.match(/^(time|mem|cpu|log)$/)) {
				$('#d_erl_tags, #d_erl_users, #d_erl_email, #d_erl_web_hook, #d_erl_web_hook_text, #d_erl_actions').show();
			}
			
			switch (new_type) {
				case 'time':
					$('#d_erl_duration').show().find('> .fr_label').html("Duration:");
					$('#s_erl_duration_cap').html('Enter the maximum duration for the time limit.');
				break;
				
				case 'mem':
					$('#d_erl_byte_amount').show();
					$('#d_erl_duration').show().find('> .fr_label').html("Sustain:");
					$('#s_erl_duration_cap').html('Specify the amount of time the memory must stay over the limit before action is taken.');
				break;
				
				case 'cpu':
					$('#d_erl_raw_amount').show().find('> .fr_label').html("Max CPU Amount:");
					$('#s_erl_raw_amount_cap').html('Enter the maximum CPU precentage for the limit (100 = 1 core maxed).');
					$('#d_erl_duration').show().find('> .fr_label').html("Sustain:");
					$('#s_erl_duration_cap').html('Specify the amount of time the CPU must stay over the limit before action is taken.');
				break;
				
				case 'log':
					$('#d_erl_byte_amount').show();
				break;
				
				case 'job':
					$('#d_erl_raw_amount').show().find('> .fr_label').html("Max Concurrent Jobs:");
					$('#s_erl_raw_amount_cap').html('Enter the maximum number of concurrent jobs to allow.');
					$('#d_erl_job_weight, #d_erl_rate_limit, #d_erl_cap_key').show();
				break;
				
				case 'retry':
					$('#d_erl_raw_amount').show().find('> .fr_label').html("Max Retries:");
					$('#s_erl_raw_amount_cap').html('Enter the maximum number of retries to attempt before failing the job.');
					$('#d_erl_duration').show().find('> .fr_label').html("Delay:");
					$('#s_erl_duration_cap').html('Optionally set a delay to wait between retries.');
					$('#d_erl_retry_force').show();
				break;
				
				case 'queue':
					$('#d_erl_raw_amount').show().find('> .fr_label').html("Max Queue Size:");
					$('#s_erl_raw_amount_cap').html('Enter the maximum number of queued jobs to allow.');
					$('#d_erl_duration').show().find('> .fr_label').html("Max Wait Time:");
					$('#s_erl_duration_cap').html('Optionally set the maximum amount of time jobs can stay waiting in the queue before they are aborted (0 = unlimited).');
				break;
				
				case 'file':
					$('#d_erl_raw_amount').show().find('> .fr_label').html("Max Files:");
					$('#s_erl_raw_amount_cap').html('Enter the maximum number of input files to allow.');
					$('#d_erl_file_size').show();
					$('#d_erl_file_types').show();
				break;
				
				case 'day':
					$('#d_erl_day_condition').show();
					$('#d_erl_day_amount').show();
				break;
				
				case 'tag':
					$('#d_erl_raw_amount').show().find('> .fr_label').html("Max Tags:");
					$('#s_erl_raw_amount_cap').html('Enter the maximum number of tags to allow on jobs.');
				break;
			} // switch new_type
		}; // change_limit_type
		
		change_limit_type(limit.type);
		
		$('#fe_erl_type').on('change', function() {
			change_limit_type( $(this).val() );
			
			// zero out the amount fields on change, as they do not translate between types
			$('#fe_erl_raw_amount').val(0);
			$('#fe_erl_byte_amount').val(0);
			$('#fe_erl_byte_amount_val').val(0);
			$('#fe_erl_day_amount').val(0);
			
			Dialog.autoResize();
		}); // type change
		
		SingleSelect.init( $('#fe_erl_type, #fe_erl_web_hook, #fe_erl_day_condition') );
		MultiSelect.init( $('#fe_erl_tags, #fe_erl_users') );
		RelativeTime.init( $('#fe_erl_duration') );
		RelativeBytes.init( $('#fe_erl_byte_amount, #fe_erl_file_size') );
		
		Dialog.autoResize();
	}
	
	deleteResLimit(idx) {
		// delete selected limit
		this.limits.splice( idx, 1 );
		this.renderResLimitEditor();
		this.triggerEditChange();
	}
	
	//
	// Job Action Table and Editor:
	//
	
	renderJobActionEditor() {
		// render job action editor
		var dom_prefix = this.dom_prefix;
		var html = this.getJobActionTable();
		this.div.find('#d_' + dom_prefix + '_jobact_table').html( html ).buttonize();
	}
	
	getJobActionCondition(condition) {
		// Resolve the condition label independently of the action options.
		if (typeof(condition) != 'string') return null;
		var info = find_object( config.ui.action_condition_menu, { id: condition } ) ||
			find_object( config.ui.alert_action_condition_menu, { id: condition } );
		if (info) return info;
		
		var match = condition.match(/^tag:(\w+)$/);
		if (match) {
			var tag = find_object( app.tags, { id: match[1] } ) || { title: match[1] };
			return { title: "On " + tag.title, icon: tag.icon || 'tag-outline' };
		}
		if (condition == 'instant') return { title: "Instant", icon: 'creation' };
		return null;
	}
	
	getJobActionDisplayArgs(action, link) {
		// get display args for job action
		// returns: { condition, type, text, desc, icon }
		var disp = { condition: this.getJobActionCondition(action.condition) };
		
		switch (action.type) {
			case 'email':
				disp.type = "Send Email";
				var parts = [];
				if (action.users && action.users.length) parts.push( '' + commify(action.users.length) + ' ' + pluralize('user', action.users.length) );
				if (action.email) parts.push( action.email );
				if (!parts.length) parts = [ '(None)' ];
				disp.text = disp.desc = parts.join(', ');
				disp.icon = 'email-arrow-right-outline';
			break;
			
			case 'web_hook':
				disp.type = "Web Hook";
				var web_hook = find_object( app.web_hooks, { id: action.web_hook } );
				disp.text = web_hook ? web_hook.title : "(Web Hook not found)";
				disp.desc = this.getNiceWebHook(web_hook, link);
				disp.icon = 'webhook';
			break;
			
			case 'run_event':
				disp.type = "Run Event";
				var event = find_object( app.events, { id: action.event_id } );
				disp.text = event ? event.title : "(Event not found)";
				disp.desc = this.getNiceEvent(event, link);
				disp.icon = 'calendar-clock';
			break;
			
			case 'channel':
				disp.type = "Notify Channel";
				var channel = find_object( app.channels, { id: action.channel_id } );
				disp.text = channel ? channel.title : "(Channel not found)";
				disp.desc = this.getNiceChannel(channel, link);
				disp.icon = 'bullhorn-outline';
			break;
			
			case 'snapshot':
				disp.type = "Take Snapshot";
				disp.text = disp.desc = "(Current Server)";
				disp.icon = 'monitor-screenshot';
			break;
			
			case 'store':
				disp.type = "Store Bucket";
				var bucket = find_object( app.buckets, { id: action.bucket_id } );
				disp.text = bucket ? bucket.title : "(Bucket not found)";
				disp.desc = this.getNiceBucket(bucket, link);
				disp.icon = 'import';
			break;
			
			case 'fetch':
				disp.type = "Fetch Bucket";
				var bucket = find_object( app.buckets, { id: action.bucket_id } );
				disp.text = bucket ? bucket.title : "(Bucket not found)";
				disp.desc = this.getNiceBucket(bucket, link);
				disp.icon = 'export';
			break;
			
			case 'ticket':
				disp.type = 'Create Ticket';
				var ticket_type = find_object( config.ui.ticket_types, { id: action.ticket_type } ) || { title: "(Unknown)" };
				disp.text = ticket_type.title;
				disp.desc = this.getNiceTicketType(action.ticket_type);
				disp.icon = 'text-box-plus-outline';
			break;
			
			case 'suspend':
				disp.type = "Suspend Job";
				var label = "";
				if ((action.users && Array.isArray(action.users) && action.users.length) || action.email?.length) label = "Send Email";
				if (action.web_hook) label += (label.length ? ', ' : '') + "Web Hook";
				disp.text = disp.desc = label || 'n/a';
				disp.icon = 'motion-pause-outline';
			break;
			
			case 'tag':
				disp.type = "Apply Tags";
				disp.text = this.getNiceTagListText(action.tags);
				disp.desc = this.getNiceTagList(action.tags, link);
				disp.icon = 'tag-plus-outline';
			break;
			
			case 'label':
				disp.type = "Apply Label";
				disp.text = '"' + strip_html(action.label) + '"';
				disp.desc = `&ldquo;${strip_html(action.label)}&rdquo;`;
				disp.icon = 'label-outline';
			break;
			
			case 'disable':
				disp.type = "Disable Event";
				disp.text = disp.desc = "(Current Event)";
				disp.icon = 'cancel';
			break;
			
			case 'delete':
				disp.type = "Delete Event";
				disp.text = disp.desc = "(Current Event)";
				disp.icon = 'trash-can-outline';
			break;
			
			case 'plugin':
				disp.type = "Plugin";
				var plugin = find_object( app.plugins, { id: action.plugin_id, type: 'action' } );
				disp.text = plugin ? plugin.title : "(Plugin not found)";
				disp.desc = this.getNicePlugin(plugin, link);
				disp.icon = 'power-plug';
			break;
			
		} // switch item.type
		
		return disp;
	}
	
	getJobActionTable() {
		// get html for job action table
		var self = this;
		var html = '';
		var rows = this.actions;
		var cols = ['<i class="mdi mdi-checkbox-marked-outline"></i>', 'Condition', 'Type', 'Description', 'Actions'];
		var add_link = '<div class="button small secondary" onClick="$P().editJobAction(-1)"><i class="mdi mdi-plus-circle-outline">&nbsp;</i>New Action...</div>';
		
		if (!rows.length) return add_link;
		
		var targs = {
			rows: rows,
			cols: cols,
			data_type: 'action',
			class: 'data_grid c_action_grid',
			empty_msg: add_link,
			always_append_empty_msg: true,
			grid_template_columns: '40px auto auto auto auto'
		};
		
		html += this.getCompactGrid(targs, function(item, idx) {
			var links = [];
			links.push( '<button class="link" onClick="$P().editJobAction('+idx+')"><b>Edit</b></button>' );
			links.push( '<button class="link danger" onClick="$P().deleteJobAction('+idx+')"><b>Delete</b></button>' );
			
			var disp = self.getJobActionDisplayArgs(item);
			
			var tds = [
				'<div class="td_drag_handle" style="cursor:default">' + self.getFormCheckbox({
					checked: item.enabled,
					onChange: '$P().toggleJobActionEnabled(this,' + idx + ')'
				}) + '</div>',
				'<div class="td_big nowrap"><button class="link" onClick="$P().editJobAction('+idx+')"><i class="mdi mdi-' + disp.condition.icon + '"></i>' + disp.condition.title + '</button></div>',
				'<div class="td_big ellip"><i class="mdi mdi-' + disp.icon + '">&nbsp;</i>' + disp.type + '</div>',
				'<div class="ellip">' + disp.desc + '</div>',
				'<div class="">' + links.join(' | ') + '</div>'
			];
			
			if (!item.enabled) tds.className = 'disabled';
			return tds;
		} ); // getCompactGrid
		
		return html;
	}
	
	toggleJobActionEnabled(elem, idx) {
		// toggle job action checkbox, actually do the enable/disable here, update row
		var item = this.actions[idx];
		item.enabled = !!$(elem).is(':checked');
		
		if (item.enabled) $(elem).closest('ul').removeClass('disabled');
		else $(elem).closest('ul').addClass('disabled');
		
		this.triggerEditChange();
	}
	
	editJobAction(idx) {
		// show dialog to select job action for event
		// action: { condition, type, email?, url? }
		var self = this;
		var action = (idx > -1) ? this.actions[idx] : { condition: 'error', type: 'email', email: '', enabled: true };
		var title = (idx > -1) ? "Editing Job Action" : "New Job Action";
		var btn = (idx > -1) ? ['check-circle', "Accept"] : ['plus-circle', "Add Action"];
		
		this.showEditJobActionDialog({
			action: action,
			title: title,
			btn: btn,
			show_condition: true,
			
			action_type_filter: function(item) { 
				// JH 2026-05-12 experiment: allowing suspend at the event level
				// return !item.id.match(/^(suspend)$/); 
				return true;
			},
			
			callback: function(action) {
				// see if we need to add or replace
				if (idx == -1) {
					self.actions.push(action);
				}
				else self.actions[idx] = action;
				
				// keep list sorted
				sort_by(self.actions, 'condition');
				
				self.triggerEditChange();
				self.renderJobActionEditor();
			}
		});
	}
	
	showEditJobActionDialog(opts) {
		// show dialog to select job action
		var self = this;
		var { action, title, btn, callback } = opts;
		var action_types = opts.action_type_filter ? config.ui.action_type_menu.filter(opts.action_type_filter) : config.ui.action_type_menu;
		
		var html = '<div class="dialog_box_content scroll maximize">';
		
		html += this.getFormRow({
			label: 'Status:',
			content: this.getFormCheckbox({
				id: 'fe_eja_enabled',
				label: 'Action Enabled',
				checked: action.enabled
			}),
			caption: 'Enable or disable the action.'
		});
		
		if (opts.show_condition) {
			html += this.getFormRow({
				label: 'Condition:',
				content: this.getFormMenuSingle({
					id: 'fe_eja_condition',
					title: 'Select Condition',
					options: opts.conditions || [ 
						...config.ui.action_condition_menu.filter( function(item) { return item.id != 'continue'; } )
					].concat(
						this.buildOptGroup( app.tags, "On Custom Tag:", 'tag-outline', 'tag:' )
					),
					value: action.condition
				}),
				caption: 'Select the desired condition for the action.'
			});
		}
		
		html += this.getFormRow({
			label: 'Action Type:',
			content: this.getFormMenuSingle({
				id: 'fe_eja_type',
				title: 'Select Action Type',
				options: action_types,
				value: action.type
			}),
			caption: 'Select the desired action type.'
		});
		
		// suspend sources
		html += this.getFormRow({
			id: 'd_eja_suspend_sources',
			label: 'Job Triggers:',
			content: this.getFormMenuMulti({
				id: 'fe_eja_suspend_sources',
				title: 'Select Job Triggers',
				placeholder: '(Always Suspend)',
				options: config.ui.job_source_types.filter( (item) => { return item.id != 'workflow'; } ),
				values: action.sources || [],
				default_icon: '',
				'data-hold': 1
			}),
			caption: 'Optionally limit the suspension action to only specific job triggers.'
		});
		
		// email
		html += this.getFormRow({
			id: 'd_eja_users',
			label: 'Email Users:',
			content: this.getFormMenuMulti({
				id: 'fe_eja_users',
				title: 'Select Users',
				placeholder: 'None',
				options: app.users.map( function(user) {
					return { id: user.username, title: user.full_name, icon: user.icon || '' };
				} ),
				values: action.users || [],
				default_icon: 'account',
				'data-hold': 1,
				'data-private': 1
				// 'data-shrinkwrap': 1
			}),
			caption: 'Select which users should be emailed for the action.'
		});
		html += this.getFormRow({
			id: 'd_eja_email',
			label: 'Extra Recipients:',
			content: this.getFormText({
				id: 'fe_eja_email',
				// type: 'email',
				// multiple: 'multiple',
				spellcheck: 'false',
				autocomplete: 'off',
				maxlength: 8192,
				placeholder: 'email1@sample.com, email2@sample.com',
				value: action.email || '',
				'data-private': ''
			}),
			caption: 'Optionally enter one or more additional email addresses for the action.'
		});
		html += this.getFormRow({
			id: 'd_eja_body',
			label: 'Custom Email:',
			content: this.getFormTextarea({
				id: 'fe_eja_body',
				rows: 1,
				value: action.body || '',
				style: 'display:none'
			}) + `<div class="button small secondary" onClick="$P().edit_eja_body()"><i class="mdi mdi-text-box-edit-outline">&nbsp;</i>Edit Email Content...</div>`,
			caption: 'Optionally provide a custom email body, using Markdown source.  See [Custom Email](#Docs/actions/custom-email) for details.'
		});
		
		// web hook
		html += this.getFormRow({
			id: 'd_eja_web_hook',
			label: 'Web Hook:',
			content: this.getFormMenuSingle({
				id: 'fe_eja_web_hook',
				title: 'Select Web Hook',
				options: [ ['', '(None)'] ].concat( app.web_hooks ),
				value: action.web_hook,
				default_icon: 'webhook'
			}),
			caption: 'Select a Web Hook to fire for the action.'
		});
		html += this.getFormRow({
			id: 'd_eja_web_hook_text',
			label: 'Custom Text:',
			content: this.getFormTextarea({
				id: 'fe_eja_web_hook_text',
				rows: 3,
				class: 'monospace',
				autocomplete: 'off',
				maxlength: 8192,
				value: action.text
			}),
			caption: 'Optionally enter custom text to be appended to the end of the web hook system message.'
		});
		
		// run event
		html += this.getFormRow({
			id: 'd_eja_run_job',
			label: 'Event:',
			content: this.getFormMenuSingle({
				id: 'fe_eja_event',
				title: 'Select Event',
				options: this.getCategorizedEvents(),
				value: action.event_id,
				default_icon: 'calendar-clock'
			}),
			caption: 'Select which event to run for the action.'
		});
		
		// event params
		html += this.getFormRow({
			id: 'd_eja_event_params',
			label: 'User Parameters:',
			content: '<div id="d_eja_event_param_editor" class="plugin_param_editor_cont"></div>',
			caption: 'Enter values for all the Event-defined parameters here.'
		});
		
		// start delay
		html += this.getFormRow({
			id: 'd_eja_start_delay',
			label: 'Start Delay:',
			content: this.getFormRelativeTime({
				id: 'fe_eja_start_delay',
				value: action.start_delay || 0
			}),
			caption: 'Optionally set a starting delay for the custom job.'
		});
		
		// clear alert on success (alert-specific)
		if (opts.alert) {
			html += this.getFormRow({
				id: 'd_eja_target_server',
				label: 'Target Options:',
				content: this.getFormCheckbox({
					id: 'fe_eja_target_server',
					label: 'Target Alert Server',
					checked: action.target_server
				}),
				caption: 'Optionally override the event targets to run the job on the alert server.'
			});
			
			html += this.getFormRow({
				id: 'd_eja_clear_alert',
				label: 'Alert Options:',
				content: this.getFormCheckbox({
					id: 'fe_eja_clear_alert',
					label: 'Clear Alert on Job Completion',
					checked: action.clear_alert
				}),
				caption: 'Optionally clear the alert when the job completes.'
			});
		}
		else {
			// include job output
			html += this.getFormRow({
				id: 'd_eja_job_output',
				label: 'Extras:',
				content: this.getFormCheckbox({
					id: 'fe_eja_job_output',
					label: 'Include Job Output',
					checked: !!action.include_output
				}),
				caption: 'Optionally include the current job\'s raw output as a text input to the new job. [Learn More](#Docs/actions/including-job-output)'
			});
		}
		
		// notification channel
		html += this.getFormRow({
			id: 'd_eja_channel',
			label: 'Channel:',
			content: this.getFormMenuSingle({
				id: 'fe_eja_channel',
				title: 'Select Channel',
				options: app.channels,
				value: action.channel_id || '',
				default_icon: 'bullhorn-outline'
			}),
			caption: 'Select which channel to notify for the action.'
		});
		
		// bucket
		html += this.getFormRow({
			id: 'd_eja_bucket',
			label: 'Storage Bucket:',
			content: this.getFormMenuSingle({
				id: 'fe_eja_bucket',
				title: 'Select Bucket',
				options: app.buckets,
				value: action.bucket_id || '',
				default_icon: 'pail-outline'
			}),
			caption: 'Select which bucket to use for the action.'
		});
		
		// bucket type
		html += this.getFormRow({
			id: 'd_eja_bucket_sync',
			label: 'Sync Type:',
			content: this.getFormMenuSingle({
				id: 'fe_eja_bucket_sync',
				title: 'Select Sync Type',
				options: [ { id: 'data_and_files', title: "Both" }, { id: 'data', title: "Data Only" }, { id: 'files', title: "Files Only" } ],
				value: action.bucket_sync || '',
				default_icon: ''
			}),
			caption: 'For this action you can choose to sync data only, files only, or both data and files with the bucket.'
		});
		
		// bucket filespec
		html += this.getFormRow({
			id: 'd_eja_bucket_glob',
			label: 'File Match:',
			content: this.getFormText({
				id: 'fe_eja_bucket_glob',
				class: 'monospace',
				spellcheck: 'false',
				autocomplete: 'off',
				maxlength: 256,
				placeholder: '*',
				value: action.bucket_glob || ''
			}),
			caption: 'If you have chosen to sync files, optionally enter a glob pattern here to include only certain files.'
		});
		
		// ticket type
		html += this.getFormRow({
			id: 'd_nt_type',
			label: 'Ticket Type:',
			content: this.getFormMenuSingle({
				id: 'fe_nt_type',
				options: config.ui.ticket_types,
				value: action.ticket_type || 'issue',
				// 'data-shrinkwrap': 1
			})
		});
		
		// ticket assignees
		html += this.getFormRow({
			id: 'd_nt_assignees',
			label: 'Ticket Assignees:',
			content: this.getFormMenuMulti({
				id: 'fe_nt_assignees',
				options: app.users.map( function(user) { return { id: user.username, title: user.full_name, icon: user.icon || 'account' }; } ),
				values: action.ticket_assignees || [ app.username ],
				auto_add: true,
				// 'data-shrinkwrap': 1
			})
		});
		
		// ticket tags
		html += this.getFormRow({
			id: 'd_nt_tags',
			label: 'Ticket Tags:',
			content: this.getFormMenuMulti({
				id: 'fe_nt_tags',
				options: app.tags,
				values: action.ticket_tags || [],
				// 'data-shrinkwrap': 1
			})
		});
		
		// ticket due
		html += this.getFormRow({
			id: 'd_nt_due_preset',
			label: 'Ticket Due Date:',
			content: this.getFormMenuSingle({
				id: 'fe_nt_due_preset',
				options: config.ui.new_ticket_dues,
				value: '',
				// 'data-shrinkwrap': 1
			})
		});
		
		// tags
		html += this.getFormRow({
			id: 'd_eja_tags',
			label: 'Select Tags:',
			content: this.getFormMenuMulti({
				id: 'fe_eja_tags',
				title: 'Select Tags',
				placeholder: 'None',
				options: app.tags,
				values: action.tags || [],
				default_icon: 'tag-outline',
				// 'data-shrinkwrap': 1
			}),
			caption: 'Select one or more tags to apply.'
		});
		
		// label
		html += this.getFormRow({
			id: 'd_eja_label',
			label: 'Custom Label:',
			content: this.getFormText({
				id: 'fe_eja_label',
				spellcheck: 'false',
				autocomplete: 'off',
				maxlength: 8192,
				placeholder: '',
				value: action.label || ''
			}),
			caption: 'Enter a custom label to apply to the job.'
		});
		
		// plugin
		html += this.getFormRow({
			id: 'd_eja_plugin',
			label: 'Action Plugin:',
			content: this.getFormMenuSingle({
				id: 'fe_eja_plugin',
				title: 'Select Action Plugin',
				options: app.plugins.filter( function(plugin) { return plugin.type == 'action'; } ),
				value: action.plugin_id,
				default_icon: 'power-plug-outline'
			}),
			caption: 'Select Plugin to use as the action.'
		});
		
		// plugin params
		html += this.getFormRow({
			id: 'd_eja_plugin_params',
			label: 'Parameters:',
			content: '<div id="d_eja_param_editor" class="plugin_param_editor_cont"></div>',
			caption: 'Enter values for all the Plugin-defined parameters here.'
		});
		
		html += '</div>';
		Dialog.confirm( title, html, btn, function(result) {
			if (!result) return;
			
			action = {
				enabled: $('#fe_eja_enabled').is(':checked'),
				type: $('#fe_eja_type').val()
			};
			if (opts.show_condition) action.condition = $('#fe_eja_condition').val();
			
			switch (action.type) {
				case 'email':
					action.users = $('#fe_eja_users').val();
					action.email = $('#fe_eja_email').val();
					action.body = $('#fe_eja_body').val().trim();
					if (!action.users.length && !action.email) {
						return app.doError("Please select one or more users, or enter one or more custom email addresses.");
					}
				break;
				
				case 'web_hook':
					action.web_hook = $('#fe_eja_web_hook').val();
					if (!action.web_hook) return app.badField('#fe_eja_web_hook', "Please select a web hook for the action.");
					action.text = $('#fe_eja_web_hook_text').val().trim();
				break;
				
				case 'run_event':
					action.event_id = $('#fe_eja_event').val();
					if (!action.event_id) return app.badField('#fe_eja_event', "Please select an event to run for the action.");
					if (opts.alert) {
						action.target_server = $('#fe_eja_target_server').is(':checked');
						action.clear_alert = $('#fe_eja_clear_alert').is(':checked');
					}
					else {
						action.include_output = $('#fe_eja_job_output').is(':checked');
					}
					var event = find_object( app.events, { id: action.event_id } );
					if (!event) return app.badField('#fe_eja_event', "Event not found.");
					action.start_delay = parseInt( $('#fe_eja_start_delay').val() );
					action.params = self.getParamValues( event.fields || [] );
					if (!action.params) return false; // invalid
				break;
				
				case 'channel':
					action.channel_id = $('#fe_eja_channel').val();
					if (!action.channel_id) return app.badField('#fe_eja_channel', "Please select a notification channel for the action.");
				break;
				
				case 'store':
				case 'fetch':
					action.bucket_id = $('#fe_eja_bucket').val();
					if (!action.bucket_id) return app.badField('#fe_eja_bucket', "Please select a storage bucket for the action.");
					
					action.bucket_sync = $('#fe_eja_bucket_sync').val();
					action.bucket_glob = $('#fe_eja_bucket_glob').val();
				break;
				
				case 'ticket':
					action.ticket_type = $('#fe_nt_type').val();
					action.ticket_assignees = $('#fe_nt_assignees').val();
					action.ticket_tags = $('#fe_nt_tags').val();
					action.ticket_due = $('#fe_nt_due_preset').val();
				break;
				
				case 'suspend':
					action.sources = $('#fe_eja_suspend_sources').val();
					action.users = $('#fe_eja_users').val();
					action.email = $('#fe_eja_email').val();
					action.web_hook = $('#fe_eja_web_hook').val();
					action.text = $('#fe_eja_web_hook_text').val().trim();
				break;
				
				case 'tag':
					action.tags = $('#fe_eja_tags').val();
					if (!action.tags.length) return app.badField('#fe_eja_tags', "Please select one or more tags to apply.");
				break;
				
				case 'label':
					action.label = strip_html($('#fe_eja_label').val()).trim();
					if (!action.label.length) return app.badField('#fe_eja_label', "Please enter a custom label to apply.");
				break;
				
				case 'plugin':
					action.plugin_id = $('#fe_eja_plugin').val();
					if (!action.plugin_id) return app.badField('#fe_eja_plugin', "Please select a Plugin for the action.");
					action.params = self.getPluginParamValues( action.plugin_id );
					if (!action.params) return false; // invalid
				break;
			} // switch action.type
			
			Dialog.hide();
			callback( action );
		} ); // Dialog.confirm
		
		var change_action_type = function(new_type) {
			$('#d_eja_email, #d_eja_users, #d_eja_body, #d_eja_web_hook, #d_eja_web_hook_text, #d_eja_run_job, #d_eja_target_server, #d_eja_clear_alert, #d_eja_event_params, #d_eja_start_delay, #d_eja_job_output, #d_eja_channel, #d_eja_bucket, #d_eja_bucket_sync, #d_eja_bucket_glob, #d_nt_type, #d_nt_assignees, #d_nt_tags, #d_nt_due_preset, #d_eja_tags, #d_eja_label, #d_eja_suspend_sources, #d_eja_plugin, #d_eja_plugin_params').hide();
			
			switch (new_type) {
				case 'email':
					$('#d_eja_email').show();
					$('#d_eja_users').show();
					$('#d_eja_body').show();
				break;
				
				case 'web_hook':
					$('#d_eja_web_hook').show();
					$('#d_eja_web_hook_text').show();
				break;
				
				case 'run_event':
					$('#d_eja_run_job').show();
					$('#d_eja_start_delay').show();
					if (opts.alert) {
						$('#d_eja_target_server').show();
						$('#d_eja_clear_alert').show();
					}
					else {
						$('#d_eja_job_output').show();
					}
					$('#d_eja_event_params').show();
					var event = find_object( app.events, { id: $('#fe_eja_event').val() } ) || {};
					$('#d_eja_event_param_editor').html( self.getParamEditor(event.fields || [], action.params) ).buttonize();
				break;
				
				case 'channel':
					$('#d_eja_channel').show();
				break;
				
				case 'snapshot':
					// hide all
				break;
				
				case 'store':
				case 'fetch':
					$('#d_eja_bucket, #d_eja_bucket_sync, #d_eja_bucket_glob').show();
				break;
				
				case 'ticket':
					$('#d_nt_type, #d_nt_assignees, #d_nt_tags, #d_nt_due_preset').show();
				break;
				
				case 'suspend':
					$('#d_eja_suspend_sources').show();
					$('#d_eja_email').show();
					$('#d_eja_users').show();
					$('#d_eja_web_hook').show();
					$('#d_eja_web_hook_text').show();
				break;
				
				case 'tag':
					$('#d_eja_tags').show();
				break;
				
				case 'label':
					$('#d_eja_label').show();
				break;
				
				case 'disable':
					// hide all
				break;
				
				case 'delete':
					// hide all
				break;
				
				case 'plugin':
					$('#d_eja_plugin').show();
					$('#d_eja_plugin_params').show();
					$('#d_eja_param_editor').html( self.getPluginParamEditor( $('#fe_eja_plugin').val(), action.params || {} ) ).buttonize();
				break;
			} // switch new_type
			
			Dialog.autoResize();
		}; // change_action_type
		
		change_action_type(action.type);
		
		$('#fe_eja_type').on('change', function() {
			change_action_type( $(this).val() );
		}); // type change
		
		$('#fe_eja_plugin').on('change', function() {
			$('#d_eja_param_editor').html( self.getPluginParamEditor( $(this).val(), action.params || {} ) ).buttonize();
			Dialog.autoResize();
		}); // plugin change
		
		$('#fe_eja_event').on('change', function() {
			var event = find_object( app.events, { id: $('#fe_eja_event').val() } ) || {};
			$('#d_eja_event_param_editor').html( self.getParamEditor(event.fields || [], action.params || {}) ).buttonize();
			Dialog.autoResize();
		}); // event change
		
		MultiSelect.init( $('#fe_eja_users, #fe_nt_assignees, #fe_nt_tags, #fe_eja_tags, #fe_eja_suspend_sources') );
		SingleSelect.init( $('#fe_eja_condition, #fe_eja_type, #fe_eja_event, #fe_eja_channel, #fe_eja_web_hook, #fe_eja_plugin, #fe_eja_bucket, #fe_eja_bucket_sync, #fe_nt_type, #fe_nt_due_preset') );
		RelativeTime.init( $('#fe_eja_start_delay') );
		
		Dialog.autoResize();
	}
	
	edit_eja_body() {
		// popup markdown editor for test dialog
		this.editCodeAuto({
			title: "Edit Email Content", 
			code: $('#fe_eja_body').val(), 
			format: 'gfm',
			callback: function(new_value) {
				$('#fe_eja_body').val( new_value );
			}
		});
	}
	
	deleteJobAction(idx) {
		// delete selected limit
		this.actions.splice( idx, 1 );
		this.renderJobActionEditor();
		this.triggerEditChange();
	}
	
	// Plugin Params
	
	getPluginParamEditor(plugin_id, params, explore = false) {
		// get HTML for plugin param editor
		// { "id":"script", "type":"textarea", "title":"Script Source", "value": "#!/bin/sh\n\n# Enter your shell script code here" },
		var self = this;
		var html = '';
		if (!plugin_id) return '(No Plugin selected.)';
		
		var plugin = find_object( app.plugins, { id: plugin_id } );
		if (!plugin) return "(Could not locate Plugin definition: " + plugin_id + ")";
		if (!plugin.params.length) return '(The selected Plugin has no configurable parameters defined.)';
		
		var explore_start = '';
		var explore_end = '';
		if (explore) {
			explore_start = `<div class="form_row_compact"><div>`;
			explore_end = `</div><div class="form_suffix_icon mdi mdi-database-search-outline" title="Open Job Data Explorer..." onClick="$P().openJobDataExplorer(this)"></div></div>`;
		}
		
		var in_group = false;
		
		plugin.params.forEach( function(param) {
			var elem_id = 'fe_pp_' + plugin_id + '_' + param.id;
			var elem_value = (param.id in params) ? params[param.id] : param.value;
			// Legacy or directly imported definitions may lack values.  Render them as
			// empty controls instead of stringifying undefined into the UI.
			if (typeof(elem_value) == 'undefined') elem_value = '';
			var elem_dis = (param.locked && !app.isAdmin()) ? 'disabled' : undefined; 
			var elem_icon = config.ui.control_type_icons[param.type];
			if (param.type == 'hidden') return;
			
			if (param.type == 'group') {
				if (in_group) html += `</fieldset>`;
				html += `<fieldset class="info_fieldset">`;
				html += `<legend>${strip_html(param.title)}</legend>`;
				if (param.caption) html += `<div class="tool_desc">${renderMarkdownText(param.caption, true)}</div>`;
				in_group = true;
				return;
			}
			
			// toolset breaks out of a previous group
			if ((param.type == 'toolset') && in_group) { html += `</fieldset>`; in_group = false; }
			
			if (param.type != 'checkbox') {
				if (elem_dis) html += '<div class="info_label" style="color:var(--red)"><i class="mdi mdi-lock">&nbsp;</i>' + param.title + ' (Admin Locked)</div>';
				else html += '<div class="info_label">' + param.title + '</div>';
			}
			
			html += '<div class="info_value" aria-label="' + param.title + '">';
			
			switch (param.type) {
				case 'text':
					var text_args = { 
						id: elem_id, 
						type: param.variant || 'text', 
						value: '' + elem_value, 
						class: 'monospace', 
						disabled: elem_dis, 
						autocomplete: 'off',
						spellcheck: 'false'
					};
					if (param.variant == 'number') {
						text_args.step = 'any';
						if (param.range && String(param.range).replace(/\s+/g, '').match(/^(-?\d*\.?\d+)-(-?\d*\.?\d+)\/(any|-?\d*\.?\d+)$/i)) {
							text_args.min = RegExp.$1;
							text_args.max = RegExp.$2;
							text_args.step = RegExp.$3;
						}
						if (elem_value === null) text_args.value = '';
					}
					if (!param.variant || param.variant.match(/^(password|text|tel)$/)) {
						// only show explorer icon for non-validating text variants
						html += explore_start + self.getFormText(text_args) + explore_end;
					}
					else {
						html += self.getFormText(text_args);
					}
				break;
				
				case 'textarea':
					html += explore_start + self.getFormTextarea({ 
						id: elem_id, 
						value: elem_value, 
						rows: 5, 
						class: 'monospace', 
						disabled: elem_dis,
						spellcheck: 'false',
						onkeydown: "captureTabs(this, event)"
					}) + explore_end;
				break;
				
				case 'code':
					html += self.getFormTextarea({ id: elem_id, value: elem_value, rows: 1, disabled: elem_dis, style: 'display:none' });
					if (elem_dis) {
						html += '<div class="button small danger" onClick="$P().viewPluginParamCode(\'' + plugin_id + '\',\'' + param.id + '\')"><i class="mdi mdi-code-json">&nbsp;</i>View Code...</div>';
					}
					else {
						html += '<div class="button small secondary" onClick="$P().editPluginParamCode(\'' + plugin_id + '\',\'' + param.id + '\')"><i class="mdi mdi-text-box-edit-outline">&nbsp;</i>Edit Code...</div>';
					}
				break;
				
				case 'json':
					if (typeof(elem_value) == 'object') elem_value = JSON.stringify(elem_value, null, "\t");
					html += self.getFormTextarea({ id: elem_id, value: elem_value, rows: 1, disabled: elem_dis, style: 'display:none' });
					if (elem_dis) {
						html += '<div class="button small danger" onClick="$P().viewPluginParamCode(\'' + plugin_id + '\',\'' + param.id + '\')"><i class="mdi mdi-code-json">&nbsp;</i>View JSON...</div>';
					}
					else {
						html += '<div class="button small secondary" onClick="$P().editPluginParamCode(\'' + plugin_id + '\',\'' + param.id + '\')"><i class="mdi mdi-text-box-edit-outline">&nbsp;</i>Edit JSON...</div>';
					}
				break;
				
				case 'checkbox':
					html += self.getFormCheckbox({ id: elem_id, label: param.title, checked: !!elem_value, disabled: elem_dis });
				break;
				
				case 'select':
					if (param.multiple) {
						elem_value = (param.id in params) ? always_array(params[param.id]) : [];
						html += self.getFormMenuMulti({ id: elem_id, values: elem_value, options: self.csvToMenuItems(param.value), disabled: elem_dis, title: param.title, placeholder: '(None)', 'data-hold': 1, 'data-select-all': 1 });
					}
					else {
						elem_value = (param.id in params) ? always_string(params[param.id]) : '';
						html += self.getFormMenuSingle({ id: elem_id, value: elem_value, options: self.csvToMenuItems(param.value), disabled: elem_dis, title: param.title });
					}
				break;
				
				case 'bucket':
					var bucket = find_object( app.buckets, { id: param.bucket_id } );
					if (bucket) {
						if (param.multiple) {
							elem_value = (param.id in params) ? always_array(params[param.id]) : [];
							var menu_opts = self.getBucketMenuItems(bucket.id, param.bucket_path, elem_id, elem_value);
							html += self.getFormMenuMulti({ id: elem_id, values: elem_value, options: menu_opts, disabled: elem_dis, title: param.title, placeholder: '(None)', 'data-hold': 1, 'data-select-all': 1 });
						}
						else {
							elem_value = (param.id in params) ? always_string(params[param.id]) : '';
							var menu_opts = self.getBucketMenuItems(bucket.id, param.bucket_path, elem_id, elem_value);
							html += self.getFormMenuSingle({ id: elem_id, value: elem_value, options: menu_opts, disabled: elem_dis, title: param.title });
						}
					}
					else {
						html += `<input type="hidden" id="${elem_id}" value="">(Bucket Not Found)`;
					}
				break;
				
				case 'system':
					if (param.multiple) {
						elem_value = (param.id in params) ? always_array(params[param.id]) : [];
						html += self.getFormMenuMulti({ id: elem_id, value: elem_value, options: self.getSystemMenuItems(param.list_id, 'multi'), disabled: elem_dis, title: param.title, placeholder: '(None)', 'data-hold': 1, 'data-select-all': 1 });
					}
					else {
						elem_value = (param.id in params) ? always_string(params[param.id]) : '';
						html += self.getFormMenuSingle({ id: elem_id, value: elem_value, options: self.getSystemMenuItems(param.list_id), disabled: elem_dis, title: param.title });
					}
				break;
				
				case 'toolset':
					var data = param.data || { tools: [] };
					if (!data.tools) data.tools = [];
					var tools = data.tools;
					if (!tools.length) {
						tools.push( { id: '', title: 'No Tools', description: 'No tools defined in toolset.', fields: [] } );
						elem_dis = true;
					}
					
					var default_tool_id = data.default || tools[0].id;
					elem_value = (param.id in params) ? params[param.id] : default_tool_id;
					
					// make sure tool exists (plugin may have changed), default to first tool
					var tool = find_object( tools, { id: elem_value } );
					if (!tool) {
						tool = tools[0];
						elem_value = tool.id;
					}
					
					html += self.getFormMenuSingle({ 
						id: elem_id, 
						value: elem_value, 
						options: tools, 
						disabled: elem_dis, 
						title: param.title,
						onChange: `$P().changePluginParamTool('${plugin_id}','${param.id}',${explore})` 
					});
					
					if (param.caption) html += '<div class="info_caption">' + renderMarkdownText(param.caption, true) + '</div>';
					
					html += `<fieldset id="fs_toolset_${plugin_id}_${param.id}" class="info_fieldset">`;
					html += `<legend>${strip_html(tool.title)}</legend>`;
					if (tool.description) html += `<div class="tool_desc">${renderMarkdownText(tool.description, true)}</div>`;
					if (tool.fields && tool.fields.length) html += self.getParamEditor(tool.fields, params, explore);
					html += `</fieldset>`;
				break;
			} // switch type
			
			if (param.type != 'toolset') {
				if (param.caption) html += '<div class="info_caption">' + renderMarkdownText(param.caption, true) + '</div>';
				else if (elem_dis) html += '<div class="info_caption">This parameter is locked, and only editable by administrators.</div>';
			}
			
			html += '</div>';
		} ); // foreach param
		
		if (in_group) html += `</fieldset>`;
		
		return html;
	}
	
	getBucketMenuItems(bucket_id, data_path, dom_id, elem_value) {
		// pull bucket menu items from cache, or schedule an async load here and now
		var self = this;
		if (!app.bucketMenuItemCache) app.bucketMenuItemCache = {};
		if (app.bucketMenuItemCache[bucket_id]) {
			var items = data_path ? get_path(app.bucketMenuItemCache[bucket_id], data_path) : app.bucketMenuItemCache[bucket_id];
			if (items && (typeof(items) == 'string')) items = items.split(/\,\s*/);
			if (!items || !Array.isArray(items)) items = [ { id: '', title: "Menu Data Not Found" } ];
			return items;
		}
		
		// fetch items in background, and populate DOM element and cache
		app.api.get( 'app/get_bucket', { id: bucket_id }, function(resp) {
			app.bucketMenuItemCache[bucket_id] = resp.data;
			if (!self.active) return; // sanity
			
			var items = data_path ? get_path(resp.data, data_path) : resp.data;
			if (items && (typeof(items) == 'string')) items = items.split(/\,\s*/);
			if (!items || !Array.isArray(items)) items = [ { id: '', title: "Menu Data Not Found" } ];
			
			var $menu = $('#' + dom_id);
			if (!$menu.length) return; // sanity
			
			$menu.html( render_menu_options( items, elem_value, false ) ).trigger('change');
		}); // api.get
		
		return [ { id: '', title: "..." } ];
	}
	
	changePluginParamTool(plugin_id, param_id, explore = false) {
		// change tool in toolset, redraw fields
		var elem_id = 'fe_pp_' + plugin_id + '_' + CSS.escape(param_id);
		var elem_value = $('#' + elem_id).val();
		
		var plugin = find_object( app.plugins, { id: plugin_id } );
		if (!plugin) return; // sanity
		
		var param = find_object( plugin.params, { id: param_id } );
		if (!param) return; // sanity
		
		var data = param.data || { tools: [] };
		if (!data.tools) data.tools = [];
		var tools = data.tools;
		var tool = find_object( tools, { id: elem_value } );
		if (!tool) return; // sanity
		
		var $fieldset = $(`#fs_toolset_${plugin_id}_${CSS.escape(param_id)}`);
		var html = '';
		
		html += `<legend>${strip_html(tool.title)}</legend>`;
		if (tool.description) html += `<div class="tool_desc">${renderMarkdownText(tool.description, true)}</div>`;
		if (tool.fields && tool.fields.length) html += this.getParamEditor(tool.fields, {}, explore);
		
		$fieldset.html(html).buttonize();
	}
	
	viewPluginParamCode(plugin_id, param_id) {
		// show plugin param code (no editing)
		var elem_id = 'fe_pp_' + plugin_id + '_' + CSS.escape(param_id);
		var elem_value = $('#' + elem_id).val();
		
		var plugin = find_object( app.plugins, { id: plugin_id } );
		if (!plugin) return; // sanity
		
		var param = find_object( plugin.params, { id: param_id } );
		if (!param) return; // sanity
		
		this.viewCodeAuto(param.title + ' (View Only)', elem_value);
	}
	
	editPluginParamCode(plugin_id, param_id) {
		// open editor for code plugin param
		var self = this;
		var elem_id = 'fe_pp_' + plugin_id + '_' + CSS.escape(param_id);
		var elem_value = $('#' + elem_id).val();
		
		var plugin = find_object( app.plugins, { id: plugin_id } );
		if (!plugin) return; // sanity
		
		var param = find_object( plugin.params, { id: param_id } );
		if (!param) return; // sanity
		
		this.editCodeAuto({
			title: param.title, 
			code: elem_value, 
			format: (param.type == 'json') ? 'json' : '',
			editor_config: {
				lineNumbers: true
			},
			callback: function(new_value) {
				$('#' + elem_id).val( new_value );
				if (!Dialog.active) self.triggerEditChange();
			}
		});
	}
	
	getPluginParamValues(plugin_id, force) {
		// get all values for params hash
		var self = this;
		var params = {};
		var plugin = find_object( app.plugins, { id: plugin_id } );
		if (!plugin) return {}; // should never happen
		var is_valid = true;
		
		plugin.params.forEach( function(param) {
			if (!is_valid) return;
			var elem_sel = '#fe_pp_' + plugin_id + '_' + CSS.escape(param.id);
			
			switch (param.type) {
				case 'hidden':
					params[ param.id ] = param.value;
				break;
				
				case 'checkbox':
					params[ param.id ] = !!$(elem_sel).is(':checked');
				break;
				
				case 'toolset':
					var tool_id = params[ param.id ] = $(elem_sel).val();
					
					if (!param.data || !param.data.tools) return; // sanity
					var tool = find_object( param.data.tools, { id: tool_id } );
					if (!tool) return; // sanity
					
					var tool_values = self.getParamValues(tool.fields || [], !force);
					if (!tool_values) { is_valid = false; return; } // invalid
					
					merge_hash_into( params, tool_values );
				break;
				
				default:
					params[ param.id ] = $(elem_sel).val();
					if (param.required && !params[ param.id ].length && !force) {
						app.badField(elem_sel, "The &ldquo;" + param.title + "&rdquo; field is required.");
						is_valid = false;
					}
					else if (!force && param.variant && !param.variant.match(/^(password|text|tel)$/) && !$(elem_sel)[0].validity.valid) {
						app.badField(elem_sel, "The &ldquo;" + param.title + "&rdquo; field is invalid.");
						is_valid = false;
					}
					else if (param.type == 'json') {
						try { params[ param.id ] = JSON.parse( params[param.id] ); }
						catch (err) {
							app.badField(elem_sel, "The &ldquo;" + param.title + "&rdquo; field is invalid.");
							is_valid = false;
						}
					}
					else if (param.variant == 'number') {
						if (param.required || params[ param.id ].length) {
							params[ param.id ] = parseFloat( params[ param.id ] );
							if (isNaN(params[ param.id ])) {
								app.badField(elem_sel, "The &ldquo;" + param.title + "&rdquo; field is invalid.");
								is_valid = false;
							} // NaN
						} // required or length
						else params[ param.id ] = null;
					} // number
					
					if (param.regex && str_value(params[ param.id ]).length && !str_value(params[ param.id ]).match( new RegExp(param.regex) )) {
						app.badField(elem_sel, "The &ldquo;" + param.title + "&rdquo; field is invalid.");
						is_valid = false;
					}
				break;
			} // switch param.type
		}); // foreach param
		
		return is_valid ? params : false;
	}
	
	csvToMenuItems(csv) {
		// convert CSV to array of menu items, supporting inline [ids]
		var re = /\s*\[([\w\-\.]+)\]\s*/;
		
		return (''+csv).split(/\,\s*/).map( function(item) {
			if (item.match(re)) {
				var id = RegExp.$1;
				return { id, title: item.replace(re, '').trim() || '(None)' };
			}
			else return { id: item, title: item || '(None)' };
		} );
	}
	
	// Data Tree:
	
	getDataTree(obj, key_tooltip_map) {
		// get HTML for JSON tree
		var html = '';
		
		var sorted_keys = Object.keys(obj).sort((a, b) => a.localeCompare(b));
		for (var idx = 0, len = sorted_keys.length; idx < len; idx++) {
			var key = sorted_keys[idx];
			html += this.getDataBranch('', key, obj[key], key_tooltip_map);
		}
		
		return html;
	}
	
	getDataBranch(path, key, value, key_tooltip_map) {
		var html = '';
		var type = (value === null) ? 'null' : typeof(value);
		
		if (path && !key.match(/^\[\d+\]$/)) path += '.';
		path += key;
		
		var tooltip = '';
		if (key_tooltip_map && key_tooltip_map[key]) tooltip = encode_attrib_entities(key_tooltip_map[key]);
		
		if (type == 'object') {
			// hash or array
			html += `<div class="tree_row">`;
				html += `<span class="tree_ctrl mdi mdi-minus-box-outline" onClick="$P().toggleDataBranch(this)"></span>`;
				html += `<span class="tree_folder mdi mdi-folder-open-outline"></span>`;
				html += `<span class="tree_key hljs-variable" data-path="${encode_attrib_entities(path)}" title="${tooltip}"><b>${encode_entities(key)}</b></span>`;
			html += `</div>`;
		}
		
		if (Array.isArray(value)) {
			// recurse for array
			html += `<div class="tree_indent expanded">`;
			for (var idx = 0, len = value.length; idx < len; idx++) {
				html += this.getDataBranch(path, '[' + idx + ']', value[idx], key_tooltip_map);
			}
			html += `</div>`;
		}
		else if (type == 'object') {
			// recurse for hash
			html += `<div class="tree_indent expanded">`;
			var sorted_keys = Object.keys(value).sort((a, b) => a.localeCompare(b));
			for (var idx = 0, len = sorted_keys.length; idx < len; idx++) {
				var sub_key = sorted_keys[idx];
				html += this.getDataBranch(path, sub_key, value[sub_key], key_tooltip_map);
			}
			html += `</div>`;
		}
		else {
			// plain value
			var icon = 'file-outline';
			var extra_class = '';
			switch (type) {
				case 'string': icon = 'file-document-outline'; extra_class = 'hljs-string'; break;
				case 'number': icon = 'file-percent-outline'; extra_class = 'hljs-number'; break;
				case 'boolean': icon = 'file-compare'; extra_class = 'hljs-keyword'; break;
				case 'null': icon = 'file-hidden'; extra_class = 'hljs-keyword'; break;
			}
			
			html += `<div class="tree_row">`;
				html += `<span class="tree_file mdi mdi-${icon}"></span>`;
				html += `<span class="tree_key hljs-variable" data-path="${encode_attrib_entities(path)}" title="${tooltip}">${encode_entities(key)}</span>`;
				html += `<span class="tree_value ${extra_class}">${encode_entities(JSON.stringify(value))}</span>`;
			html += `</div>`;
		}
		
		return html;
	}
	
	toggleDataBranch(elem) {
		// toggle branch open/closed
		var $ctrl = $(elem);
		var $row = $ctrl.closest('.tree_row');
		var $folder = $row.find('.tree_folder');
		var $cont = $row.next();
		var duration = 300;
		
		if ($cont.hasClass('expanded')) {
			// collapse
			$cont.removeClass('expanded');
			$cont.scrollTop(0).css('height', $cont[0].scrollHeight);
			$cont.stop().animate({
				scrollTop: $cont[0].scrollHeight,
				height: 0
			}, {
				duration: duration,
				easing: 'easeOutQuart'
			});
			
			$ctrl.removeClass().addClass('tree_ctrl mdi mdi-plus-box-outline');
			$folder.removeClass().addClass('tree_folder mdi mdi-folder-outline');
		}
		else {
			// expand
			$cont.addClass('expanded');
			$cont.css('height', 0).scrollTop( $cont[0].scrollHeight );
			$cont.stop().animate({
				scrollTop: 0,
				height: $cont[0].scrollHeight
			}, {
				duration: duration,
				easing: 'easeOutQuart'
			});
			
			$ctrl.removeClass().addClass('tree_ctrl mdi mdi-minus-box-outline');
			$folder.removeClass().addClass('tree_folder mdi mdi-folder-open-outline');
		}
	}
	
	// Search Options Toggle:
	
	setupSearchOpts() {
		// make search options animate smoothly
		var self = this;
		
		var $btn = this.div.find('#btn_search_opts');
		var $icon = $btn.find('i').first();
		// var $title = $btn.find('span').first();
		var $content = $btn.closest('.box').find('div.form_grid');
		
		$content.css('overflow', 'hidden');
		
		var state = app.getPref('search_opts.' + this.ID) || 'collapsed'; // default collapsed
		if (state == 'expanded') $content.addClass('expanded');
		
		if ($content.hasClass('expanded')) {
			// $title.html('Hide Options');
			$icon.addClass('mdi mdi-chevron-up');
		}
		else {
			$content.css({ height: 0, marginBottom: 0 });
			// $title.html('Show Options');
			$icon.addClass('mdi mdi-chevron-down');
		}
	}
	
	toggleSearchOpts(elem) {
		// toggle details section open/closed
		var $btn = this.div.find('#btn_search_opts');
		var $content = $btn.closest('.box').find('div.form_grid');
		
		if ($content.hasClass('expanded')) this.collapseSearchOpts();
		else this.expandSearchOpts();
	}
	
	collapseSearchOpts() {
		// collapse toggle box
		var self = this;
		var $btn = this.div.find('#btn_search_opts');
		var $content = $btn.closest('.box').find('div.form_grid');
		var $icon = $btn.find('i').first();
		// var $title = $btn.find('span').first();
		
		if ($content.hasClass('expanded')) {
			$content.removeClass('expanded');
			
			$content.scrollTop(0).css({ height: $content[0].scrollHeight, marginBottom: '25px' });
			
			$content.stop().animate({
				scrollTop: $content[0].scrollHeight,
				height: 0,
				marginBottom: 0
			}, {
				duration: app.reducedMotion() ? 1 : 400,
				easing: 'easeOutQuart',
				complete: function() { self.updateBoxButtonFloaterState(); }
			});
			
			// $title.html('Show Options');
			$icon.removeClass().addClass('mdi mdi-chevron-down');
			app.setPref('search_opts.' + this.ID, 'collapsed');
		}
	}
	
	expandSearchOpts() {
		// expand toggle box
		var self = this;
		var $btn = this.div.find('#btn_search_opts');
		var $content = $btn.closest('.box').find('div.form_grid');
		var $icon = $btn.find('i').first();
		// var $title = $btn.find('span').first();
		
		if (!$content.hasClass('expanded')) {
			$content.addClass('expanded');
			
			$content.css({ height: 0, marginBottom: 0 }).scrollTop( $content[0].scrollHeight );
			
			$content.stop().animate({
				scrollTop: 0,
				height: $content[0].scrollHeight,
				marginBottom: '25px'
			}, {
				duration: app.reducedMotion() ? 1 : 400,
				easing: 'easeOutQuart',
				complete: function() { $content.css('height', 'auto'); self.updateBoxButtonFloaterState(); }
			});
			
			// $title.html('Hide Options');
			$icon.removeClass().addClass('mdi mdi-chevron-up');
			app.setPref('search_opts.' + this.ID, 'expanded');
		}
	}
	
	openServerDataExplorer(elem, wrap) {
		// open expression builder dialog for server data
		var self = this;
		var $input = $(elem).closest('.form_row').find('.fr_content').find('input, textarea');
		var title = config.ui.titles.server_data_explorer;
		var html = '';
		
		var servers = this.getCategorizedServers(true);
		if (!servers.length) return app.doError(config.ui.errors.sde_no_servers);
		
		html += `<div class="dialog_intro">${config.ui.intros.server_data_explorer}</div>`;
		html += '<div class="dialog_box_content scroll maximize">';
		
		// server picker
		html += this.getFormRow({
			id: 'd_ex_server',
			content: this.getFormMenuSingle({
				id: 'fe_ex_server',
				options: sort_by(servers.map( function(server) {
						return merge_objects( server, { title: server.title || server.hostname } );
					} ), 'title'),
				value: app.getPref('sde_server') || '',
				default_icon: 'router-network'
			})
		});
		
		// json tree viewer
		html += this.getFormRow({
			id: 'd_ex_tree_viewer',
			content: '<div id="d_ex_tree"><div class="ex_tree_inner"><div class="loading_container"><div class="loading"></div></div></div></div>'
		});
		
		// expression
		html += this.getFormRow({
			id: 'd_ex_exp',
			content: this.getFormText({
				id: 'fe_ex_exp',
				type: 'text',
				spellcheck: 'false',
				autocomplete: 'off',
				maxlength: 8192,
				class: 'monospace',
				value: ''
			})
		});
		
		html += '</div>'; // dialog_box_content
		
		var buttons_html = "";
		buttons_html += `<div class="button" onClick="CodeEditor.hide()"><i class="mdi mdi-close-circle-outline">&nbsp;</i>${config.ui.buttons.cancel}</div>`;
		buttons_html += `<div id="btn_ex_apply" class="button primary"><i class="mdi mdi-check-circle">&nbsp;</i>${config.ui.buttons.accept}</div>`;
		
		CodeEditor.showSimpleDialog(title, html, buttons_html);
		
		SingleSelect.init('#fe_ex_server');
		
		$('#fe_ex_server').on('change', function() {
			var id = $(this).val();
			if (!id) return; // sanity
			app.setPref('sde_server', id);
			
			// now load server host data
			app.api.get( 'app/get_server', { id }, function(resp) {
				
				// include map of plugin IDs to titles, for tooltips
				var key_tooltip_map = {};
				app.plugins.forEach( function(plugin) { key_tooltip_map[plugin.id] = plugin.title; } );
				
				// render json tree
				$('#d_ex_tree > .ex_tree_inner').html( self.getDataTree(resp.data.data, key_tooltip_map) );
				
				// add click handler to all keys
				$('#d_ex_tree .tree_key').on('click', function() {
					var path = $(this).data('path');
					$('#fe_ex_exp').val( path );
					
					// apply flash effect
					if (!$('#fe_ex_exp').hasClass('iflash')) {
						$('#fe_ex_exp').addClass('iflash').focus();
						setTimeout( function() { $('#fe_ex_exp').removeClass('iflash'); }, 1500 );
					}
				});
			} ); // api.get
		}); // on change
		
		$('#btn_ex_apply').on('click', function() {
			// apply changes and exit dialog
			if (wrap) {
				// codemirror mode
				self.editor.focus();
				self.editor.replaceSelection( ' {{' + $('#fe_ex_exp').val() + '}}' );
				
				// apply flash effect
				var $wrapper = self.editor.getWrapperElement();
				$wrapper.classList.add('iflash');
				setTimeout( function() { $wrapper.classList.remove('iflash'); }, 1500 );
			}
			else {
				var value = $input.val();
				if (value.length) value += ' ';
				
				if (wrap) value += '{{';
				value += $('#fe_ex_exp').val();
				if (wrap) value += '}}';
				
				$input.val( value.trim() );
				
				// apply flash effect
				$input.addClass('iflash').focus();
				setTimeout( function() { $input.removeClass('iflash'); }, 1500 );
			}
			
			CodeEditor.hide();
			self.triggerEditChange();
		});
		
		// trigger change to load first server
		$('#fe_ex_server').trigger('change');
	}
	
	openJobDataExplorer(elem) {
		// open job data explorer dialog
		var self = this;
		var title = "Job Data Explorer";
		var $input = $(elem).closest('.form_row_compact').find('input, textarea');
		var html = '';
		
		html += `<div class="dialog_intro">Select a previously completed job to select a data path, which will be inserted into the parameter value as a placeholder macro.</div>`;
		html += '<div class="dialog_box_content scroll maximize">';
		
		// job picker
		html += this.getFormRow({
			id: 'd_ex_job',
			content: this.getFormMenuSingle({
				id: 'fe_ex_job',
				options: [ { id: '', title: config.ui.menu_bits.generic_loading } ],
				value: ''
			})
		});
		
		// json tree viewer
		html += this.getFormRow({
			id: 'd_ex_tree_viewer',
			content: '<div id="d_ex_tree"><div class="ex_tree_inner"><div class="loading_container"><div class="loading"></div></div></div></div>'
		});
		
		// expression
		html += this.getFormRow({
			id: 'd_ex_exp',
			content: this.getFormText({
				id: 'fe_ex_exp',
				type: 'text',
				spellcheck: 'false',
				autocomplete: 'off',
				maxlength: 8192,
				class: 'monospace',
				value: ''
			})
		});
		
		html += '</div>'; // dialog_box_content
		
		var buttons_html = "";
		buttons_html += `<div class="button" onClick="CodeEditor.hide()"><i class="mdi mdi-close-circle-outline">&nbsp;</i>${config.ui.buttons.cancel}</div>`;
		buttons_html += `<div id="btn_ex_apply" class="button primary"><i class="mdi mdi-check-circle">&nbsp;</i>Insert Macro</div>`;
		
		CodeEditor.showSimpleDialog(title, html, buttons_html);
		
		SingleSelect.init('#fe_ex_job');
		
		$('#fe_ex_job').on('change', function() {
			var id = $(this).val();
			if (!id) return; // sanity
			
			// now load job details
			app.api.get( 'app/get_job', { id, remove: ['timelines', 'activity'] }, function(resp) {
				// see if job actually produced data and/or files
				var job = resp.job;
				
				if ((job.data && first_key(job.data)) || (job.files && job.files.length)) {
					var temp_data = { data: job.data || {}, files: job.files || [] };
					
					// render json tree
					$('#d_ex_tree > .ex_tree_inner').html( self.getDataTree(temp_data) );
					
					// add click handler to all keys
					$('#d_ex_tree .tree_key').on('click', function() {
						var path = $(this).data('path');
						$('#fe_ex_exp').val( path );
						
						// apply flash effect
						if (!$('#fe_ex_exp').hasClass('iflash')) {
							$('#fe_ex_exp').addClass('iflash').focus();
							setTimeout( function() { $('#fe_ex_exp').removeClass('iflash'); }, 1500 );
						}
					});
				}
				else {
					$('#d_ex_tree > .ex_tree_inner').html(`<div class="ex_tree_none">${config.ui.errors.ex_tree_no_data}</div>`);
				}
			} ); // api.get
		}); // on change
		
		$('#btn_ex_apply').on('click', function() {
			// apply changes and exit dialog
			if ($('#fe_ex_exp').val().length) {
				var value = $input.val();
				if (value.length) value += ' ';
				
				value += '{{' + $('#fe_ex_exp').val() + '}}';
				
				$input.val( value.trim() );
				
				// apply flash effect
				$input.addClass('iflash').focus();
				setTimeout( function() { $input.removeClass('iflash'); }, 1500 );
			}
			CodeEditor.hide();
			self.triggerEditChange();
		});
		
		// job search
		var squery = (this.workflow ? 'source:workflow' : '') + ' tags:_success';
		
		app.api.get( 'app/search_jobs', { query: squery, limit: config.alt_items_per_page }, function(resp) {
			var items = (resp.rows || []).map( function(job) {
				var args = self.getJobDisplayArgs(job);
				return { id: job.id, title: args.title, icon: args.icon };
			} );
			
			if (!items.length) {
				$('#fe_ex_job').html( render_menu_options( [{ id: '', title: config.ui.errors.fe_ex_job }], '' ) ).trigger('change');
				$('#d_ex_tree > .ex_tree_inner').html(`<div class="ex_tree_none">${config.ui.errors.ex_tree_none}</div>`);
				return;
			}
			
			// change menu items and fire onChange event for redraw
			$('#fe_ex_job').html( render_menu_options( items, items[0].id ) ).trigger('change');
		} ); // api.get
	}
	
	// Workflow Utilities:
	
	setupWorkflow() {
		// render all workflow nodes into container
		// expects workflow to exist in this.workflow
		var self = this;
		var html = '';
		var workflow = this.workflow;
		var $cont = this.wfGetContainer();
		
		this.wfScroll = { x:0, y:0 };
		this.wfZoom = 1;
		this.wfSelection = {};
		
		if (!workflow.nodes) workflow.nodes = [];
		if (!workflow.connections) workflow.connections = [];
		
		html += `<div id="d_wf_editor" class="wf_root" style="zoom:${this.wfZoom}">`;
		
		html += '<div class="wf_fade">';
		
		html += '<canvas id="c_wf_canvas" class="wf_canvas"></canvas>';
		
		workflow.nodes.forEach( function(node) {
			var func = 'getWF_' + node.type;
			html += self[func](node, workflow);
		} );
		
		workflow.connections.forEach( function(conn) {
			if (!conn.condition) return;
			html += self.getWFCondition(conn);
		} );
		
		html += '</div>'; // wf_fade
		html += '</div>'; // wf_editor
		
		$cont.append(html);
		
		// auto-zoom to fit, which also triggers a redraw
		this.wfZoomAuto();
		
		// scroll handler
		$cont.find('#d_wf_editor').css('touchAction', 'none').on('pointerdown', function(event) {
			var native = event.originalEvent;
			if (native.button !== 0) return; // only capture left-clicks
			var $this = $(this);
			
			event.stopPropagation();
			event.preventDefault();
			
			// if we're soldering, pause it and pop menu to create node in place
			if (self.wfSoldering) return self.solderNewNode(event);
			
			// special handler for draw edit mode
			if (self.wfEdit && (self.wfTool == 'draw')) return self.drawSelectionStart(event);
			
			// if we're in edit mode, deselect all
			if (self.wfEdit || self.wfJobRows) self.deselectAll();
			
			self.wfScroll.dragging = true;
			var start_pt = { x: event.clientX, y: event.clientY };
			var start_scroll = Object.assign( {}, self.wfScroll );
			
			$cont.addClass('dragging');
			this.setPointerCapture(native.pointerId);
			
			$this.on('pointermove.scroll', function(event) {
				if (!self.active) return; // sanity
				self.wfScroll.x = start_scroll.x - ((event.clientX - start_pt.x) / self.wfZoom);
				self.wfScroll.y = start_scroll.y - ((event.clientY - start_pt.y) / self.wfZoom);
				self.drawWorkflow();
			});
			
			$this.on('pointerup.scroll', function(event) {
				if (self.wfScroll) delete self.wfScroll.dragging;
				$this.css('cursor', '');
				$this.off('.scroll');
				$cont.removeClass('dragging');
				if (self.wfEdit) self.updateState();
			});
			
			$this.css('cursor', 'grabbing');
		});
	}
	
	wfGetContainer() {
		// get ref to outer container div
		return $('.wf_container');
	}
	
	wfComputeBounds(use_sel) {
		// calculate the outer bounds of all nodes, also size and center point
		var self = this;
		var workflow = this.workflow;
		var $cont = this.wfGetContainer();
		var bounds = false;
		
		if (!workflow.nodes.length) return false;
		
		workflow.nodes.forEach( function(node) {
			if (use_sel && !self.wfSelection[node.id]) return;
			
			var $elem = $cont.find('#d_wfn_' + node.id);
			var elem = $elem.get(0);
			var box = { left: node.x, top: node.y, right: node.x + elem.offsetWidth, bottom: node.y + elem.offsetHeight };
			if ($elem.hasClass('wf_entity')) box.bottom += 34; // entities have captions that live "outside" the offsetHeight
			if (node.type == 'controller') box.right += 64; // controller nodes are double-entity-width which offsetWidth ignores
			if (!bounds) { bounds = box; return; }
			
			if (box.left < bounds.left) bounds.left = box.left;
			if (box.top < bounds.top) bounds.top = box.top;
			if (box.right > bounds.right) bounds.right = box.right;
			if (box.bottom > bounds.bottom) bounds.bottom = box.bottom;
		});
		
		bounds.width = bounds.right - bounds.left;
		bounds.height = bounds.bottom - bounds.top;
		
		bounds.cx = Math.floor( bounds.left + (bounds.width / 2) );
		bounds.cy = Math.floor( bounds.top + (bounds.height / 2) );
		
		return bounds;
	}
	
	wfUpdateZoom() {
		// update zoom value in editor div, and set/unset special classes
		var $cont = this.wfGetContainer();
		var $editor = $cont.find('#d_wf_editor');
		$editor.css('zoom', this.wfZoom);
		
		if (app.safari) {
			// safari hack: zoom quality is abysmal
			if (this.wfZoom == 0.25) $editor.addClass('zoom_quarter');
			else $editor.removeClass('zoom_quarter');
		}
		
		// show zoom percentage
		var zoom_pct = Math.round( this.wfZoom * 100 );
		$cont.find('.wf_zoom_msg').html( zoom_pct + '%' );
		
		// update zoom button classes
		$cont.find('#d_btn_wf_zoom_in').toggleClass('disabled', (this.wfZoom >= 3));
		$cont.find('#d_btn_wf_zoom_out').toggleClass('disabled', (this.wfZoom <= 0.25));
	}
	
	wfZoomAuto() {
		// automatically zoom and center workflow nodes
		var self = this;
		var workflow = this.workflow;
		var $cont = this.wfGetContainer();
		var bounds = this.wfComputeBounds();
		
		if (!bounds) {
			// no nodes, just reset to default
			this.wfZoom = 1;
			this.wfScroll.x = 0;
			this.wfScroll.y = 0;
			this.wfUpdateZoom();
			this.drawWorkflow();
			return;
		}
		
		var cont_width = $cont.width() - 0; // adjust for vignette
		var cont_height = $cont.height() - 0; // adjust for vignette
		
		// start at default zoom, and only zoom out to fit, never in
		var dest_zoom = 1;
		
		while ((bounds.width > cont_width) || (bounds.height > cont_height)) {
			dest_zoom -= 0.25;
			cont_width = $cont.width() / dest_zoom;
			cont_height = $cont.height() / dest_zoom;
			if (dest_zoom <= 0.25) break;
		}
		
		this.wfZoom = dest_zoom;
		
		// now calculate correct scroll point
		this.wfScroll.x = Math.floor( bounds.cx - (cont_width / 2) );
		this.wfScroll.y = Math.floor( bounds.cy - (cont_height / 2) );
		
		// update display
		this.wfUpdateZoom();
		this.drawWorkflow();
		
		if (this.wfEdit) this.updateState();
	}
	
	wfZoomIn() {
		// zoom in
		var $cont = this.wfGetContainer();
		
		if (this.wfZoom < 3) {
			var cx = Math.floor( this.wfScroll.x + (($cont.width() / this.wfZoom) / 2) );
			var cy = Math.floor( this.wfScroll.y + (($cont.height() / this.wfZoom) / 2) );
			
			// zoom in centered on selection, if applicable
			if (num_keys(this.wfSelection)) {
				var bounds = this.wfComputeBounds(true);
				cx = bounds.cx;
				cy = bounds.cy;
			}
			
			if (this.wfZoom < 1) this.wfZoom += 0.25;
			else this.wfZoom += 0.5;
			
			// var bounds = this.wfComputeBounds();
			var cont_width = $cont.width() / this.wfZoom;
			var cont_height = $cont.height() / this.wfZoom;
			
			this.wfScroll.x = Math.floor( cx - (cont_width / 2) );
			this.wfScroll.y = Math.floor( cy - (cont_height / 2) );
			
			this.wfUpdateZoom();
			this.drawWorkflow();
			
			if (this.wfEdit) this.updateState();
		}
	}
	
	wfZoomOut() {
		// zoom out
		var $cont = this.wfGetContainer();
		
		if (this.wfZoom > 0.25) {
			var cx = Math.floor( this.wfScroll.x + (($cont.width() / this.wfZoom) / 2) );
			var cy = Math.floor( this.wfScroll.y + (($cont.height() / this.wfZoom) / 2) );
			
			if (this.wfZoom > 1) this.wfZoom -= 0.5;
			else this.wfZoom -= 0.25;
			
			// var bounds = this.wfComputeBounds();
			var cont_width = $cont.width() / this.wfZoom;
			var cont_height = $cont.height() / this.wfZoom;
			
			this.wfScroll.x = Math.floor( cx - (cont_width / 2) );
			this.wfScroll.y = Math.floor( cy - (cont_height / 2) );
			
			this.wfUpdateZoom();
			this.drawWorkflow();
			
			if (this.wfEdit) this.updateState();
		}
	}
	
	drawWorkflow(entire) {
		// redraw scroll positions, or entire WF editor
		var self = this;
		var workflow = this.workflow;
		var scroll = this.wfScroll;
		var $cont = this.wfGetContainer();
		
		if (entire) {
			// redraw entire workflow from scratch, for e.g. after undo/redo
			var $fade = $cont.find('.wf_fade');
			$fade.find('.wf_node, .wf_condition').remove();
			
			// append all wf_node elements
			workflow.nodes.forEach( function(node) {
				var func = 'getWF_' + node.type;
				$fade.append( self[func](node, workflow) );
			} );
			
			// append all connection w/condition (wf_condition) elements
			workflow.connections.forEach( function(conn) {
				if (!conn.condition) return;
				$fade.append( self.getWFCondition(conn) );
			} );
			
			this.wfUpdateZoom();
		}
		else {
			// fast redraw, only update positions, for zoom / scroll
			workflow.nodes.forEach( function(node) {
				var $node = $cont.find('#d_wfn_' + node.id);
				var pos = self.getWFPos(node);
				$node.css({ left: '' + pos.x + 'px', top: '' + pos.y + 'px' });
			} );
		}
		
		// adjust background position to mimic scroll
		$cont.find('#d_wf_editor').css('backgroundPosition', '' + Math.floor(0 - (scroll.x % 20)) + 'px ' + Math.floor(0 - (scroll.y % 20)) + 'px');
		
		// redraw canvas
		this.renderWFConnections();
	}
	
	getWFCondition(conn) {
		// get HTML for condition inside wire
		var classes = ['wf_condition'];
		var icon = '';
		var title = '';
		
		if (conn.condition.match(/^tag\:(\w+)$/)) {
			// custom tag
			var tag_id = RegExp.$1;
			var tag = find_object( app.tags, { id: tag_id } );
			if (!tag) tag = { id: tag_id, title: tag_id };
			
			classes.push('tag');
			icon = tag.icon || 'tag-outline';
			title = tag.title;
		}
		else {
			// std condition
			var trig = find_object( config.ui.action_condition_menu, { id: conn.condition } );
			classes.push( conn.condition );
			icon = trig.icon;
			title = trig.title;
			
			// fudge icons a bit
			if (conn.condition.match(/^(start|complete)$/) && !icon.match(/\-outline$/)) icon += '-outline';
		}
		
		return `<div class="${classes.join(' ')}" id="d_wft_${conn.id}"><i class="mdi mdi-${icon}"></i><div class="wf_trig_label">${title}</div></div>`;
	}
	
	getWFPos(node) {
		// calculate x/y position of node based on scroll and zoom
		var scroll = this.wfScroll;
		return { x: node.x - scroll.x, y: node.y - scroll.y };
	}
	
	getWFParamPreviewHTML(fields, params) {
		// get HTML presentation for set of event fields, plugin params, or toolset fields
		// Values may contain comparisons or code samples; escape them rather than strip.
		var self = this;
		var none = '<span>(None)</span>';
		var html = '';
		
		(fields || []).forEach( function(param, idx) {
			var elem_value = (param.id in params) ? params[param.id] : param.value;
			if (typeof(elem_value) == 'undefined') elem_value = '';
			var elem_icon = config.ui.control_type_icons[param.type];
			var append_html = '';
			if (param.type == 'hidden') return;
			if (param.type == 'group') return;
			
			html += '<div>'; // grid unit
			html += '<div class="info_label">' + (param.locked ? '<i class="mdi mdi-lock-outline">&nbsp;</i>' : '') + strip_html(param.title) + '</div>';
			html += '<div class="info_value">';
			
			if (param.type.match(/^(select|bucket|system)$/)) {
				// special value handling for menus
				if (param.multiple) elem_value = (param.id in params) ? always_array(params[param.id]).join(', ') : '';
				else elem_value = (param.id in params) ? always_string(params[param.id]) : '';
			}
			
			switch (param.type) {
				case 'text':
				case 'textarea':
					if ((elem_value !== null) && String(elem_value).length) {
						html += '<i class="mdi mdi-' + elem_icon + '">&nbsp;</i>';
						html += encode_entities( elem_value );
					}
					else html += none;
				break;
				
				case 'code':
					if (String(elem_value).length) {
						html += '<i class="mdi mdi-' + elem_icon + '">&nbsp;</i>';
						html += '<span class="monospace">' + encode_entities(elem_value) + '</span>';
					}
					else html += none;
				break;
				
				case 'json':
					elem_value = JSON.stringify( elem_value || {} );
					// html += '<i class="mdi mdi-' + elem_icon + '">&nbsp;</i>';
					html += '<span class="monospace">' + encode_entities(elem_value) + '</span>';
				break;
				
				case 'checkbox':
					elem_icon = elem_value ? 'checkbox-marked-outline' : 'checkbox-blank-outline';
					html += '<i class="mdi mdi-' + elem_icon + '">&nbsp;</i>';
					if (elem_value) html += 'Yes';
					else html += '<span>No</span>'; 
				break;
				
				case 'select':
					html += '<i class="mdi mdi-' + elem_icon + '">&nbsp;</i>';
					html += encode_entities( str_value(elem_value) || '(None)');
				break;
				
				case 'bucket':
					if (str_value(elem_value).length) {
						html += '<i class="mdi mdi-' + elem_icon + '">&nbsp;</i>';
						html += encode_entities( str_value(elem_value) || '(None)')
					}
					else html += self.getNiceBucket( param.bucket_id );
				break;
				
				case 'system':
					html += '<i class="mdi mdi-' + elem_icon + '">&nbsp;</i>';
					html += encode_entities( str_value(elem_value) || '(None)');
				break;
				
				case 'toolset':
					html += '<i class="mdi mdi-' + elem_icon + '">&nbsp;</i>';
					var tool = find_object( param.data.tools, { id: elem_value } );
					if (tool) {
						html += tool.title;
						append_html += self.getWFParamPreviewHTML( tool.fields, params );
					}
					else html += 'n/a';
				break;
			} // switch type
			
			html += '</div>'; // info_value
			html += '</div>'; // grid unit
			html += append_html;
		} );
		
		return html;
	}
	
	getWFEventActionPreviewHTML(event) {
		// get action details in compact list (read-only)
		var self = this;
		var html = '';
		var rows = (event.actions || []).filter( function(action) { return action.enabled; } );
		
		// add inherited category actions
		var category = find_object( app.categories, { id: event.category } ) || {};
		(category.actions || []).forEach( function(action) {
			if (action.enabled) rows.push({ ...action, source: 'category' });
		} );
		
		// add universal actions (not hidden)
		var temp_event_type = event.workflow ? 'workflow' : 'default';
		config.job_universal_actions[temp_event_type].forEach( function(action) {
			if (action.enabled && action.condition && !action.hidden) rows.push({ ...action, source: 'universal' });
		} );
		
		if (!rows.length) return '';
		
		var title = 'Inherited Actions:';
		html += `<div class="info_group"><span>${title}</span></div>`;
		html += '<div class="summary_grid single">';
		
		rows.forEach( function(item) {
			var disp = self.getJobActionDisplayArgs(item);
			
			var disp_icon = disp.icon;
			if (item.source == 'category') disp_icon = 'lock-outline';
			else if (item.source == 'universal') disp_icon = 'lock';
			
			var tooltip = item.source ? `title="(Inherited from ${item.source})"` : 'title="(Inherited from event)"';
			// if ((item.source == 'category') || (item.source == 'universal')) tooltip += ` style="color:var(--cyan)"`;
			
			html += '<div>'; // grid unit
			html += `<div class="info_label">${disp.condition.title}</div>`;
			html += `<div class="info_value" ${tooltip}><i class="mdi mdi-${disp_icon}">&nbsp;</i>${disp.type}</div>`;
			html += '</div>'; // grid unit
		} ); // foreach action
		
		html += '</div>'; // summary_grid
		
		return html;
	}
	
	getWFEventLimitPreviewHTML(event) {
		// get resource limit details in compact table (read-only)
		var self = this;
		var html = '';
		var rows = (event.limits || []).filter( function(limit) { return limit.enabled; } );
		
		// add inherited category limits
		var category = find_object( app.categories, { id: event.category } ) || {};
		(category.limits || []).forEach( function(limit) {
			if (limit.enabled) rows.push({ ...limit, source: 'category' });
		} );
		
		// add universal limits (not hidden)
		var temp_event_type = event.workflow ? 'workflow' : 'default';
		config.job_universal_limits[temp_event_type].forEach( function(limit) {
			if (limit.enabled && limit.type && !limit.hidden) rows.push({ ...limit, source: 'universal' });
		} );
		
		if (!rows.length) return '';
		
		var title = 'Inherited Limits:';
		html += `<div class="info_group"><span>${title}</span></div>`;
		html += '<div class="summary_grid single">';
		
		rows.forEach( function(item) {
			var { nice_title, nice_desc, icon } = self.getResLimitDisplayArgs(item);
			
			if (item.source == 'category') icon = 'lock-outline';
			else if (item.source == 'universal') icon = 'lock';
			
			var tooltip = item.source ? `title="(Inherited from ${item.source})"` : 'title="(Inherited from event)"';
			// if ((item.source == 'category') || (item.source == 'universal')) tooltip += ` style="color:var(--cyan)"`;
			
			html += '<div>'; // grid unit
			html += `<div class="info_label">${nice_title}</div>`;
			html += `<div class="info_value" ${tooltip}><i class="mdi mdi-${icon}">&nbsp;</i>${nice_desc}</div>`;
			html += '</div>'; // grid unit
		} ); // foreach action
		
		html += '</div>'; // summary_grid
		
		return html;
	}
	
	getWF_event(node, workflow) {
		// get HTML for single workflow node of type event
		var html = '';
		var pos = this.getWFPos(node);
		var classes = ['wf_node', 'wf_event'];
		
		var event = find_object( app.events, { id: node.data.event } );
		if (!event) {
			// oh dear, event was deleted from under us
			event = { title: '(Event Missing)' };
			classes.push('wf_error');
		}
		
		var params = node.data.params;
		var default_icon = (event.type == 'workflow') ? 'clipboard-flow-outline' : config.ui.data_types.event.icon;
		var title = node.data.label || event.title;
		var icon = event.icon || default_icon;
		var toggle = (this.ID == 'Workflows') ? `<i class="mdi mdi-unfold-more-horizontal toggle_compact clicky" title="Toggle Compact"></i>` : '';
		
		var replay = '';
		if (node.data.replay) {
			if (this.ID == 'Workflows') replay = `<div class="wf_event_title_pill replay icon" title="Replay"><i class="mdi mdi-replay"></i></div>`;
			else replay = `<div class="wf_event_title_pill replay"><i class="mdi mdi-replay"></i>Replay</div>`;
		}
		
		html += `<div id="d_wfn_${node.id}" class="${classes.join(' ')}" style="left:${pos.x}px; top:${pos.y}px;" aria-label="${encode_attrib_entities(title)}">
			<div class="wf_event_title">
				<div class="wf_event_title_text"><i class="mdi mdi-drag"></i><i class="mdi mdi-${icon}"></i>${title}</div>
				<div class="wf_event_title_widget">${replay}${toggle}</div>
			</div>
			<div class="wf_body">
				<div class="wf_fallback_icon"><i class="mdi mdi-${icon}"></i></div>
				<div class="summary_grid double">
		`;
		
		// category
		html += '<div>'; // grid unit
		html += '<div class="info_label">Category</div>';
		html += '<div class="info_value">' + this.getNiceCategory(node.data.category || event.category, false) + '</div>';
		html += '</div>'; // grid unit
		
		// plugin
		html += '<div>'; // grid unit
		html += '<div class="info_label">Plugin</div>';
		html += '<div class="info_value">' + this.getNicePlugin(event.plugin, false) + '</div>';
		html += '</div>'; // grid unit
		
		// targets
		var event_targets = (node.data.targets && node.data.targets.length) ? node.data.targets : event.targets;
		html += '<div>'; // grid unit
		html += '<div class="info_label">Targets</div>';
		html += '<div class="info_value">' + this.getNiceTargetList(event_targets, false) + '</div>';
		html += '</div>'; // grid unit
		
		// tags
		html += '<div>'; // grid unit
		html += '<div class="info_label">Tags</div>';
		html += '<div class="info_value">' + this.getNiceTagList(node.data.tags || []) + '</div>';
		html += '</div>'; // grid unit
		
		html += '</div>'; // summary_grid
		
		if (!node.compact) {
			if (event.fields && event.fields.filter( function(param) { return param.type != 'hidden'; } ).length) {
				html += `<div class="info_group"><span>User Parameters:</span></div>`;
				html += '<div class="summary_grid single">';
				html += this.getWFParamPreviewHTML(event.fields, params);
				html += '</div>'; // summary_grid
			}
			
			html += this.getWFEventActionPreviewHTML(event);
			html += this.getWFEventLimitPreviewHTML(event);
		}
		
		html += '</div>'; // wf_body
		
		html += `
			<div class="wf_pole wf_input_pole"><i class="mdi mdi-chevron-right"></i></div>
			<div class="wf_pole wf_output_pole"><i class="mdi mdi-chevron-right"></i></div>
			<div class="wf_pole wf_down_pole"><i class="mdi mdi-chevron-down"></i></div>
		</div>`;
		
		return html;
	}
	
	getWF_job(node, workflow) {
		// get HTML for single workflow node of type job
		var html = '';
		var pos = this.getWFPos(node);
		var classes = ['wf_node', 'wf_event'];
		
		var plugin = find_object( app.plugins, { id: node.data.plugin } );
		if (!plugin) {
			// oh dear, plugin was deleted from under us
			plugin = { title: '(Plugin Missing)' };
			classes.push('wf_error');
		}
		
		var params = node.data.params;
		var title = node.data.label || plugin.title;
		var icon = plugin.icon || config.ui.data_types.plugin.icon;
		var toggle = (this.ID == 'Workflows') ? `<i class="mdi mdi-unfold-more-horizontal toggle_compact clicky" title="Toggle Compact"></i>` : '';
		
		var replay = '';
		if (node.data.replay) {
			if (this.ID == 'Workflows') replay = `<div class="wf_event_title_pill replay icon" title="Replay"><i class="mdi mdi-replay"></i></div>`;
			else replay = `<div class="wf_event_title_pill replay"><i class="mdi mdi-replay"></i>Replay</div>`;
		}
		
		html += `<div id="d_wfn_${node.id}" class="${classes.join(' ')}" style="left:${pos.x}px; top:${pos.y}px;" aria-label="${encode_attrib_entities(title)}">
			<div class="wf_event_title">
				<div class="wf_event_title_text"><i class="mdi mdi-drag"></i><i class="mdi mdi-${icon}"></i>${title}</div>
				<div class="wf_event_title_widget">${replay}${toggle}</div>
			</div>
			<div class="wf_body">
				<div class="wf_fallback_icon"><i class="mdi mdi-${icon}"></i></div>
				<div class="summary_grid double">
		`;
		
		// category
		html += '<div>'; // grid unit
		html += '<div class="info_label">Category</div>';
		html += '<div class="info_value">' + this.getNiceCategory(node.data.category, false) + '</div>';
		html += '</div>'; // grid unit
		
		// plugin
		html += '<div>'; // grid unit
		html += '<div class="info_label">Plugin</div>';
		html += '<div class="info_value">' + this.getNicePlugin(node.data.plugin, false) + '</div>';
		html += '</div>'; // grid unit
		
		// targets
		html += '<div>'; // grid unit
		html += '<div class="info_label">Targets</div>';
		html += '<div class="info_value">' + this.getNiceTargetList(node.data.targets, false) + '</div>';
		html += '</div>'; // grid unit
		
		// tags
		html += '<div>'; // grid unit
		html += '<div class="info_label">Tags</div>';
		html += '<div class="info_value">' + this.getNiceTagList(node.data.tags || []) + '</div>';
		html += '</div>'; // grid unit
		
		html += '</div>'; // summary_grid
		
		if (!node.compact) {
			if (plugin.params && plugin.params.filter( function(param) { return param.type != 'hidden'; } ).length) {
				html += `<div class="info_group"><span>Plugin Parameters:</span></div>`;
				html += '<div class="summary_grid single">';
				html += this.getWFParamPreviewHTML(plugin.params, params);
				html += '</div>'; // summary_grid
			}
			
			html += this.getWFEventActionPreviewHTML(node.data);
			html += this.getWFEventLimitPreviewHTML(node.data);
		}
		
		html += '</div>'; // wf_body
		
		html += `
			<div class="wf_pole wf_input_pole"><i class="mdi mdi-chevron-right"></i></div>
			<div class="wf_pole wf_output_pole"><i class="mdi mdi-chevron-right"></i></div>
			<div class="wf_pole wf_down_pole"><i class="mdi mdi-chevron-down"></i></div>
		</div>`;
		
		return html;
	}
	
	getWF_action(node, workflow) {
		// get HTML for single workflow node of type action
		var html = '';
		var pos = this.getWFPos(node);
		var action = node.data;
		var icon = '';
		var title = '';
		var label = '';
		
		var classes = ['wf_node', 'wf_entity'];
		if (!action.enabled) classes.push('disabled');
		
		switch (action.type) {
			case 'email':
				title = "Send Email";
				icon = 'email-arrow-right-outline';
				if (action.users && action.users.length) label = commify(action.users.length) + ' ' + pluralize('user', action.users.length);
			break;
			
			case 'web_hook':
				var web_hook = find_object( app.web_hooks, { id: action.web_hook } );
				if (!web_hook) classes.push('error');
				title = "Web Hook";
				label = web_hook ? web_hook.title : "(Not found)";
				icon = web_hook ? (web_hook.icon || 'webhook') : 'alert-decagram-outline';
			break;
			
			case 'run_event':
				var event = find_object( app.events, { id: action.event_id } );
				if (!event) classes.push('error');
				title = "Run Event";
				label = event ? event.title : "(Not found)";
				icon = event ? (event.icon || 'calendar-clock') : 'alert-decagram-outline';
			break;
			
			case 'channel':
				var channel = find_object( app.channels, { id: action.channel_id } );
				if (!channel) classes.push('error');
				title = "Notify Channel";
				label = channel ? channel.title : "(Not found)";
				icon = channel ? (channel.icon || 'bullhorn-outline') : 'alert-decagram-outline';
			break;
			
			case 'snapshot':
				title = "Snapshot";
				label = "(Current server)";
				icon = 'monitor-screenshot';
			break;
			
			case 'store':
				var bucket = find_object( app.buckets, { id: action.bucket_id } );
				if (!bucket) classes.push('error');
				title = "Store Bucket";
				label = bucket ? bucket.title : "(Not found)";
				icon = bucket ? (bucket.icon || 'pail-outline') : 'alert-decagram-outline';
			break;
			
			case 'fetch':
				var bucket = find_object( app.buckets, { id: action.bucket_id } );
				if (!bucket) classes.push('error');
				title = "Fetch Bucket";
				label = bucket ? bucket.title : "(Not found)";
				icon = bucket ? (bucket.icon || 'pail-outline') : 'alert-decagram-outline';
			break;
			
			case 'ticket':
				title = "Create Ticket";
				var ticket_type = find_object( config.ui.ticket_types, { id: action.ticket_type } );
				label = ticket_type.title;
				icon = 'text-box-plus-outline';
			break;
			
			case 'suspend':
				title = "Suspend Job";
				label = "";
				if ((action.users && action.users.length) || action.email?.length) label = "Send Email";
				if (action.web_hook) label += (label.length ? ', ' : '') + "Web Hook";
				icon = 'motion-pause-outline';
			break;
			
			case 'tag':
				title = "Apply Tags";
				label = this.getNiceTagListText(action.tags);
				icon = 'tag-plus-outline';
			break;
			
			case 'label':
				title = "Apply Label";
				label = `&ldquo;${strip_html(action.label)}&rdquo;`;
				icon = 'label-outline';
			break;
			
			case 'disable':
				title = "Disable Event";
				label = "(Current event)";
				icon = 'cancel';
			break;
			
			case 'delete':
				title = "Delete Event";
				label = "(Current event)";
				icon = 'trash-can-outline';
			break;
			
			case 'plugin':
				var plugin = find_object( app.plugins, { id: action.plugin_id, type: 'action' } );
				if (!plugin) classes.push('error');
				title = "Plugin";
				label = plugin ? plugin.title : "(Not found)";
				icon = plugin ? (plugin.icon || 'power-plug') : 'alert-decagram-outline';
			break;
			
			default:
				title = "Unknown Action";
				label = "";
				icon = 'help';
			break;
		} // switch action.type
		
		if (!action.enabled) label = '(Disabled)';
		
		html += `<div id="d_wfn_${node.id}" class="${classes.join(' ')}" style="left:${pos.x}px; top:${pos.y}px;" aria-label="${encode_attrib_entities(title)}">
			<div class="wf_ent_action">
				<i class="mdi mdi-${icon}"></i>
				<div class="wf_pole wf_input_pole"><i class="mdi mdi-chevron-right"></i></div>
			</div>
			<span class="wf_ent_title">${title}</span>
			<span class="wf_ent_label">${label}</span>
		</div>`;
		
		return html;
	}
	
	getWF_limit(node, workflow) {
		// get HTML for single workflow node of type action
		var html = '';
		var pos = this.getWFPos(node);
		var limit = node.data;
		
		var classes = ['wf_node', 'wf_entity'];
		if (!limit.enabled) classes.push('disabled');
		
		var { nice_title, short_desc, icon } = this.getResLimitDisplayArgs(limit);
		
		if (!limit.enabled) short_desc = '(Disabled)';
		
		html += `<div id="d_wfn_${node.id}" class="${classes.join(' ')}" style="left:${pos.x}px; top:${pos.y}px;" aria-label="${encode_attrib_entities(nice_title)}">
			<div class="wf_ent_limit">
				<i class="mdi mdi-${icon}"></i>
				<div class="wf_pole wf_up_pole"><i class="mdi mdi-chevron-up"></i></div>
			</div>
			<span class="wf_ent_title">${nice_title}</span>
			<span class="wf_ent_label">${short_desc}</span>
		</div>`;
		
		return html;
	}
	
	getWF_trigger(node, workflow) {
		// get HTML for single workflow node of type trigger
		var html = '';
		var pos = this.getWFPos(node);
		
		var trigger = null;
		if (this.event?.triggers) trigger = find_object( this.event.triggers, { id: node.id } );
		else if (this.job?.triggers) trigger = find_object( this.job.triggers, { id: node.id } );
		if (!trigger) return; // sanity
		
		var classes = ['wf_node', 'wf_entity'];
		var inner_classes = ['wf_ent_trigger'];
		if (!trigger.enabled) classes.push('disabled');
		
		var { nice_icon, nice_type, alt_type, nice_desc, alt_icon, short_desc } = this.getTriggerDisplayArgs(trigger);
		var nice_title = nice_type;
		var icon = alt_icon;
		var pole = `<div class="wf_pole wf_output_pole"><i class="mdi mdi-chevron-right"></i></div>`;
		
		// massage titles
		if (!trigger.enabled) short_desc = '(Disabled)';
		if (trigger.type.match(/^(interval|single|startup|keyboard|activity)$/)) nice_title = alt_type;
		
		if (trigger.type.match(/^(catchup|nth|range|blackout|delay|precision|quiet|plugin)$/)) {
			// option triggers are rendered as pure circles with no pole
			nice_title = alt_type;
			inner_classes.push('wf_option');
			pole = '';
		}
		
		html += `<div id="d_wfn_${node.id}" class="${classes.join(' ')}" style="left:${pos.x}px; top:${pos.y}px;" aria-label="${encode_attrib_entities(nice_title)}">
			<div class="${inner_classes.join(' ')}">
				<i class="mdi mdi-${icon}"></i>
				${pole}
			</div>
			<span class="wf_ent_title">${nice_title}</span>
			<span class="wf_ent_label">${short_desc}</span>
		</div>`;
		
		return html;
	}
	
	getWF_controller(node, workflow) {
		// get HTML for single workflow node of type controller
		var html = '';
		var pos = this.getWFPos(node);
		var classes = ['wf_node', 'wf_entity'];
		
		var { icon, title } = find_object( config.ui.workflow_controller_type_menu, { id: node.data.controller } );
		var label = '';
		
		switch (node.data.controller) {
			case 'multiplex':
				if (node.data.stagger) label = get_text_from_seconds(node.data.stagger, true, true) + ' stagger';
			break;
			
			case 'wait':
				label = get_text_from_seconds(node.data.wait, true, false);
			break;
			
			case 'repeat':
				label = '' + node.data.repeat + ' ' + pluralize('iteration', node.data.repeat);
			break;
			
			case 'split':
				label = '<span class="monospace">' + encode_entities(node.data.split) + '</span>';
			break;
			
			case 'decision':
				label = '<span class="monospace">' + encode_entities(node.data.decision) + '</span>';
				if (node.data.label) title = strip_html( node.data.label );
				if (node.data.icon) icon = node.data.icon;
			break;
		} // switch type
		
		html += `<div id="d_wfn_${node.id}" class="${classes.join(' ')}" style="left:${pos.x}px; top:${pos.y}px;" aria-label="${encode_attrib_entities(title)}">
			<div class="wf_ent_controller">
				<i class="mdi mdi-${icon}"></i>
				<div class="wf_pole wf_input_pole"><i class="mdi mdi-chevron-right"></i></div>
				<div class="wf_pole wf_output_pole"><i class="mdi mdi-chevron-right"></i></div>
			</div>
			<span class="wf_ent_title" style="left:0">${title}</span>
			<span class="wf_ent_label" style="left:0">${label}</span>
		</div>`;
		
		return html;
	}
	
	getWF_note(node, workflow) {
		// get HTML for single workflow node of type note
		var html = '';
		var pos = this.getWFPos(node);
		var classes = ['wf_node', 'wf_note'];
		if (node.data.wide) classes.push('wf_wide');
		if (node.data.color) classes.push('note_' + node.data.color);
		
		// Preserve Markdown source and escape embedded HTML during rendering.
		var text = node.data.body.trim() || config.ui.messages.wf_note_empty;
		var body = renderMarkdownText(text);
		
		html += `<div id="d_wfn_${node.id}" class="${classes.join(' ')}" style="left:${pos.x}px; top:${pos.y}px;" aria-label="${config.ui.labels.wf_note}">
			<div class="markdown-body">${body}</div>
		</div>`;
		
		return html;
	}
	
	renderWFConnections() {
		// draw all lines connecting nodes
		var self = this;
		var workflow = this.workflow;
		var $cont = this.wfGetContainer();
		var canvas = $cont.find('#c_wf_canvas').get(0);
		var ctx = canvas.getContext('2d');
		
		var width = $cont.width();
		var height = $cont.height();
		
		canvas.width = width * window.devicePixelRatio;
		canvas.height = height * window.devicePixelRatio;
		
		if (!workflow.connections.length) return;
		
		ctx.save();
		
		if (app.safari && (this.wfZoom != 1)) {
			// hack for safari user zoom (sigh)
			var safari_zoom = window.outerWidth / window.innerWidth;
			ctx.scale( (window.devicePixelRatio * this.wfZoom) / safari_zoom, (window.devicePixelRatio * this.wfZoom) / safari_zoom );
		}
		else {
			// sane browsers
			ctx.scale( window.devicePixelRatio * this.wfZoom, window.devicePixelRatio * this.wfZoom );
		}
		// ctx.translate( 0 - this.wfScroll.x, 0 - this.wfScroll.y );
		
		ctx.lineJoin = "round";
		ctx.lineWidth = (this.wfZoom == 0.25) ? 8 : 4;
		// ctx.strokeStyle = "rgba(128,130,132,0.5)";
		// ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
		// ctx.shadowOffsetX = 8;
		// ctx.shadowOffsetY = 8;
		// ctx.shadowBlur = 32;
		
		// index all nodes by id for quick lookups
		var nodes = {};
		workflow.nodes.forEach( function(node) { nodes[ node.id ] = node; });
		
		// iterate over all connections
		workflow.connections.forEach( function(conn) {
			var source = nodes[ conn.source ];
			var dest = nodes[ conn.dest ];
			
			var style = {
				"source_pole": "wf_output_pole",
				"dest_pole": "wf_input_pole",
				"start_dir": "right",
				"end_dir": "left",
				"custom": { 
					"strokeStyle": "rgba(128,130,132,0.6)" 
					// strokeStyle: app.getCSSVar('--icon-color')
				}
			};
			
			if (dest.type == 'limit') {
				style.source_pole = 'wf_down_pole';
				style.dest_pole = 'wf_up_pole';
				style.start_dir = 'bottom';
				style.end_dir = 'top';
				style.custom.lineDash = [4, 4];
			}
			// else if (source.type == 'trigger') {
			// 	var trigger = find_object( self.event.triggers, { id: source.id } );
			// 	if (trigger && trigger.enabled) style.custom = { strokeStyle: app.getCSSVar('--orange') };
			// }
			
			self.renderWFConnection({
				conn: conn,
				ctx: ctx,
				sel1: `#d_wfn_${source.id} .${style.source_pole}`,
				sel2: `#d_wfn_${dest.id} .${style.dest_pole}`,
				start_dir: style.start_dir,
				end_dir: style.end_dir,
				custom: style.custom || {}
			});
		});
		
		ctx.restore();
	}
	
	getWFCenterPoint(sel) {
		// get x/y coords of center of pole, relative to canvas origin
		var el = $(sel)[0];
		if (!el) return [0, 0]; // sanity
		
		var x = el.offsetWidth / 2;
		var y = el.offsetHeight / 2;
		
		while (el.id != 'd_wf_container') {
			x += el.offsetLeft;
			y += el.offsetTop;
			el = el.offsetParent;
			if (!el) break; // sanity
		}
		
		return [ x + 1, y + 1 ];
	}
	
	prepWFCondition(trig, sel1, sel2) {
		// position condition element in place between two poles
		var a = this.getWFCenterPoint(sel1);
		var b = this.getWFCenterPoint(sel2);
		var c = [
			a[0] + ((b[0] - a[0]) / 2),
			a[1] + ((b[1] - a[1]) / 2),
		];
		
		var x = Math.floor(c[0] - 16);
		var y = Math.floor(c[1] - 16);
		
		if (app.safari && (this.wfZoom != 1)) {
			// sigh
			var safari_zoom = window.outerWidth / window.innerWidth;
			x /= safari_zoom;
			y /= safari_zoom;
		}
		
		$(trig).css({
			left: '' + x + 'px',
			top: '' + y + 'px'
		});
	}
	
	renderWFConnection(opts) {
		// draw one bezier spline connection between two poles
		var { sel1, sel2, start_dir, end_dir, custom, ctx } = opts;
		
		var a = this.getWFCenterPoint(sel1);
		var b = this.getWFCenterPoint(sel2);
		var mid = [
			a[0] + ((b[0] - a[0]) / 2),
			a[1] + ((b[1] - a[1]) / 2),
		];
		
		ctx.save();
		if (opts.custom) {
			if (opts.custom.lineDash) {
				ctx.setLineDash(opts.custom.lineDash);
				delete opts.custom.lineDash;
			}
			for (var key in opts.custom) {
				ctx[key] = opts.custom[key];
			}
		}
		
		ctx.beginPath();
		ctx.moveTo( a[0], a[1] );
		
		if ((start_dir == 'right') && (end_dir == 'left') && (b[0] < a[0])) {
			var mult = 0.5 + ((Math.min( a[0] - b[0], 500 ) / 500) * 0.5);
			this.drawWFLine({ a: a, b: mid, start_dir: 'right', end_dir: 'right', mult, custom, ctx });
			this.drawWFLine({ a: mid, b: b, start_dir: 'left', end_dir: 'left', mult, custom, ctx });
		}
		else if ((start_dir == 'bottom') && (end_dir == 'top') && (b[1] < a[1])) {
			var mult = 0.5 + ((Math.min( a[1] - b[1], 500 ) / 500) * 0.5);
			this.drawWFLine({ a: a, b: mid, start_dir: 'bottom', end_dir: 'bottom', mult, custom, ctx });
			this.drawWFLine({ a: mid, b: b, start_dir: 'top', end_dir: 'top', mult, custom, ctx });
		}
		else {
			this.drawWFLine({ a, b, start_dir, end_dir, custom, ctx });
		}
		
		ctx.stroke();
		ctx.restore();
		
		if (opts.conn && opts.conn.condition) {
			this.prepWFCondition( '#d_wft_' + opts.conn.id, sel1, sel2 );
		}
	}
	
	drawWFLine(opts) {
		// draw one bezier spline connection between two poles
		var { a, b, start_dir, end_dir, ctx } = opts;
		
		var dist = distance(a, b);
		
		var start_offset_x = 0;
		var start_offset_y = 0;
		var end_offset_x = 0;
		var end_offset_y = 0;
		var mult = opts.mult || 0.25;
		
		switch (start_dir) {
			case 'left': start_offset_x = dist * (mult * -1); break;
			case 'right': start_offset_x = dist * mult; break;
			case 'top': start_offset_y = dist * (mult * -1); break;
			case 'bottom': start_offset_y = dist * mult; break;
		}
		switch (end_dir) {
			case 'left': end_offset_x = dist * (mult * -1); break;
			case 'right': end_offset_x = dist * mult; break;
			case 'top': end_offset_y = dist * (mult * -1); break;
			case 'bottom': end_offset_y = dist * mult; break;
		}
		
		ctx.bezierCurveTo(
			a[0] + start_offset_x,
			a[1] + start_offset_y,
			b[0] + end_offset_x,
			b[1] + end_offset_y,
			b[0],
			b[1]
		);
	}
	
	//
	// Param Editor Tools
	//
	
	renderParamEditor() {
		// render plugin param editor
		if (!this.active) return; // sanity
		
		var html = this.getParamsTable();
		this.div.find('#d_params_table').html( html ).buttonize();
		
		this.setupDraggableGrid({
			table_sel: this.div.find('#d_params_table div.data_grid'), 
			handle_sel: 'div.td_drag_handle', 
			drag_ghost_sel: 'div:nth-child(2)', 
			drag_ghost_x: 5, 
			drag_ghost_y: 10, 
			callback: this.moveParam.bind(this)
		});
	}
	
	getParamsTable() {
		// get html for params table
		// Preserve literal text in defaults, hidden values and select menu choices.
		var self = this;
		var html = '';
		var rows = this.params;
		var cols = ['<i class="mdi mdi-drag-horizontal" title="Use row drag handles to reorder"></i>', 'Label', 'ID', 'Type', 'Description', 'Actions'];
		var add_link = '<div class="button small secondary" onClick="$P().editParam(-1)"><i class="mdi mdi-plus-circle-outline">&nbsp;</i>New Param...</div>';
		
		if (!rows.length) return add_link;
		
		var targs = {
			rows: rows,
			cols: cols,
			data_type: 'param',
			class: 'data_grid c_param_grid',
			empty_msg: add_link,
			always_append_empty_msg: true,
			grid_template_columns: '40px auto auto auto auto auto'
		};
		
		html += this.getCompactGrid(targs, function(item, idx) {
			var actions = [];
			actions.push( '<button class="link" onClick="$P().editParam('+idx+')"><b>Edit</b></button>' );
			actions.push( '<button class="link danger" onClick="$P().deleteParam('+idx+')"><b>Delete</b></button>' );
			
			var nice_id = item.id;
			var nice_type = config.ui.control_type_labels[item.type];
			var nice_icon = config.ui.control_type_icons[item.type];
			var nice_label_icon = item.locked ? 'lock' : 'cube-outline';
			
			var param = item;
			var has_value = ('value' in param) && (typeof(param.value) != 'undefined');
			var pairs = [];
			switch (param.type) {
				case 'text':
					if (param.variant && (param.variant !== 'text')) {
						var variant = find_object( config.ui.text_field_variants, { id: param.variant } );
						if (variant) {
							nice_type = variant.title;
							nice_icon = variant.icon;
						}
					}
					if (has_value && (param.value !== null) && String(param.value).length) pairs.push([ 'Default', '&ldquo;' + encode_entities(param.value) + '&rdquo;' ]);
					else pairs.push([ "(No default)" ]);
				break;
				
				case 'textarea':
					if (has_value && String(param.value).length) pairs.push([ 'Default', '(' + String(param.value).length + ' chars)' ]);
					else pairs.push([ "(No default)" ]);
				break;
				
				case 'code':
					if (has_value && String(param.value).length) pairs.push([ 'Default', '(' + String(param.value).length + ' chars)' ]);
					else pairs.push([ "(No default)" ]);
				break;
				
				case 'json':
					if (has_value) {
						var len = JSON.stringify(param.value, null, "\t").length;
						pairs.push([ 'Default', '(' + len + ' chars)' ]);
					}
					else pairs.push([ "(No default)" ]);
				break;
				
				case 'checkbox':
					if (has_value) pairs.push([ 'Default', param.value ? 'Checked' : 'Unchecked' ]);
					else pairs.push([ "(No default)" ]);
					if (!param.value) nice_icon = 'checkbox-blank-outline';
				break;
				
				case 'hidden':
					if (has_value) pairs.push([ 'Value', '&ldquo;' + encode_entities(param.value) + '&rdquo;' ]);
					else pairs.push([ "(No value)" ]);
				break;
				
				case 'select':
					pairs.push([ 'Items', '(' + encode_entities(has_value ? param.value : '') + ')' ]);
					if (param.multiple) nice_type += ' (Multi)';
				break;
				
				case 'bucket':
					pairs.push([ self.getNiceBucket(param.bucket_id) ]);
					if (param.multiple) nice_type += ' (Multi)';
				break;
				
				case 'system':
					pairs.push([ self.getNiceSystemList(param.list_id) ]);
					if (param.multiple) nice_type += ' (Multi)';
				break;
				
				case 'toolset':
					if (param.data && param.data.tools && param.data.tools.length) pairs.push([ commify(param.data.tools.length) + " tools in set" ]);
					else pairs.push([ "(No tools in set)" ]);
				break;
				
				case 'group':
					pairs.push([ '-' ]);
					nice_id = '-';
				break;
			}
			for (var idy = 0, ley = pairs.length; idy < ley; idy++) {
				if (pairs[idy].length == 2) pairs[idy] = '<b>' + pairs[idy][0] + ':</b> ' + pairs[idy][1];
				else pairs[idy] = pairs[idy][0];
			}
			
			return [
				'<div class="td_drag_handle" draggable="true" title="Drag to reorder"><i class="mdi mdi-drag-horizontal"></i></div>',
				'<div class="td_big nowrap ellip"><a class="link" onClick="$P().editParam('+idx+')"><i class="mdi mdi-' + nice_label_icon + '"></i>' + item.title + '</a></div>',
				'<div class="ellip mono">' + nice_id + '</div>',
				'<div class="ellip"><i class="mdi mdi-' + nice_icon + '">&nbsp;</i>' + nice_type + '</div>',
				'<div class="ellip">' + pairs.join(', ') + '</div>',
				'<div class="">' + actions.join(' | ') + '</div>'
			];
		} ); // getCompactGrid
		
		return html;
	}
	
	moveParam($rows) {
		// user completed a drag-drop reorder op
		var self = this;
		var params = [];
		
		$rows.each( function(idx) {
			var $row = $(this);
			var id = $row.data('id');
			params.push( find_object( self.params, { id: id } ) );
		});
		
		// replace contents of array without replacing the array itself
		this.params.length = 0;
		this.params.push( ...params );
		
		// prevent ghost hover bug in safari
		$(document).one( 'mousemove', function() { self.renderParamEditor(); } );
		
		this.triggerEditChange();
	}
	
	editParam(idx) {
		// show dialog to configure param
		var self = this;
		var param = (idx > -1) ? this.params[idx] : { type: 'text', variant: 'text', value: '' };
		var title = (idx > -1) ? "Editing Parameter" : "New Parameter";
		var btn = (idx > -1) ? ['check-circle', "Accept"] : ['plus-circle', "Add Param"];
		var old_param = param;
		var show_lock = !!(this.pluginType === 'event');
		
		// prepare control type menu
		var ctypes = Object.keys(config.ui.control_type_labels).map( function(key) { 
			return { 
				id: key, 
				title: config.ui.control_type_labels[key],
				icon: config.ui.control_type_icons[key]
			}; 
		} );
		sort_by( ctypes, 'title' );
		
		var html = '<div class="dialog_box_content scroll maximize">';
		
		// id
		html += this.getFormRow({
			id: 'd_epa_id',
			label: 'Param ID:',
			content: this.getFormText({
				id: 'fe_epa_id',
				class: 'monospace',
				spellcheck: 'false',
				autocomplete: 'off',
				value: param.id
			}),
			caption: 'Enter a unique ID for the parameter (alphanumerics only).'
		});
		
		// label
		html += this.getFormRow({
			label: 'Label:',
			content: this.getFormText({
				id: 'fe_epa_title',
				spellcheck: 'false',
				autocomplete: 'off',
				value: param.title
			}),
			caption: 'Enter a label for the parameter, for display purposes.'
		});
		
		// type
		html += this.getFormRow({
			label: 'Control Type:',
			content: this.getFormMenuSingle({
				id: 'fe_epa_type',
				title: 'Select Control Type',
				options: ctypes,
				value: param.type
			}),
			caption: 'Select the desired control type for the parameter.'
		});
		
		// type-specific
		html += this.getFormRow({
			id: 'd_epa_text_variant',
			label: 'Text Variant:',
			content: this.getFormMenuSingle({
				id: 'fe_epa_text_variant',
				title: 'Select Text Field Variant',
				options: config.ui.text_field_variants,
				value: param.variant || 'text'
			}),
			caption: 'Choose a UI type variant for the text field.'
		});
		html += this.getFormRow({
			id: 'd_epa_value_text',
			label: 'Default Value:',
			content: this.getFormText({
				id: 'fe_epa_value_text',
				spellcheck: 'false',
				autocomplete: 'off',
				class: 'monospace',
				value: str_value(param.value)
			}),
			caption: 'Enter the default value for the text field.'
		});
		html += this.getFormRow({
			id: 'd_epa_value_textarea',
			label: 'Default Value:',
			content: this.getFormTextarea({
				id: 'fe_epa_value_textarea',
				rows: 5,
				spellcheck: 'false',
				class: 'monospace',
				value: (param.value || '').toString()
			}),
			caption: "Enter the default value for the text box."
		});
		html += this.getFormRow({
			id: 'd_epa_value_range',
			label: 'Number Range:',
			content: this.getFormText({
				id: 'fe_epa_value_range',
				spellcheck: 'false',
				autocomplete: 'off',
				class: 'monospace',
				value: str_value(param.range)
			}),
			caption: 'Optionally enter a number range and a step increment, in the format `MIN - MAX / STEP`.  For example, to limit the number range from 0 to 100 with increments of 5, use `0 - 100 / 5`.'
		});
		html += this.getFormRow({
			id: 'd_epa_value_regex',
			label: 'Validate Pattern:',
			content: this.getFormText({
				id: 'fe_epa_value_regex',
				spellcheck: 'false',
				autocomplete: 'off',
				class: 'monospace',
				value: str_value(param.regex)
			}),
			caption: 'Optionally enter a regular expression to validate the text value.'
		});
		html += this.getFormRow({
			id: 'd_epa_value_code',
			label: 'Default Value:',
			content: this.getFormTextarea({
				id: 'fe_epa_value_code',
				rows: 1,
				value: (param.value || '').toString(),
				style: 'display:none'
			}) + '<div class="button small secondary" onClick="$P().edit_default_code_param()"><i class="mdi mdi-text-box-edit-outline">&nbsp;</i>Edit Code...</div>',
			caption: "Enter the default value for the code parameter."
		});
		html += this.getFormRow({
			id: 'd_epa_value_json',
			label: 'Default Value:',
			content: this.getFormTextarea({
				id: 'fe_epa_value_json',
				rows: 1,
				value: JSON.stringify(param.value || {}, null, "\t"),
				style: 'display:none'
			}) + '<div class="button small secondary" onClick="$P().edit_default_json_param()"><i class="mdi mdi-text-box-edit-outline">&nbsp;</i>Edit JSON...</div>',
			caption: 'Enter the default value for the JSON parameter.'
		});
		html += this.getFormRow({
			id: 'd_epa_value_checkbox',
			label: 'Default State:',
			content: this.getFormCheckbox({
				id: 'fe_epa_value_checkbox',
				label: 'Checked',
				checked: !!param.value
			}),
			caption: 'Select the default state for the checkbox.'
		});
		html += this.getFormRow({
			id: 'd_epa_value_select',
			label: 'Menu Items:',
			content: this.getFormTextarea({
				id: 'fe_epa_value_select',
				rows: 3,
				spellcheck: 'false',
				autocomplete: 'off',
				class: 'monospace',
				value: param.value || ''
			}),
			caption: "Enter items for the menu, separated by commas.  The first will be selected by default."
		});
		html += this.getFormRow({
			id: 'd_epa_value_hidden',
			label: 'Default Value:',
			content: this.getFormText({
				id: 'fe_epa_value_hidden',
				spellcheck: 'false',
				autocomplete: 'off',
				class: 'monospace',
				value: param.value || ''
			}),
			caption: 'Enter the default value for the hidden field.'
		});
		html += this.getFormRow({
			id: 'd_epa_value_toolset',
			label: 'Edit Toolset:',
			content: self.getFormTextarea({ 
				id: 'fe_epa_value_toolset', 
				value: JSON.stringify( param.data || { tools: [ { id: 'sample', title: "Sample Tool", fields: [ { id: 'field1', title: "Field 1", type: 'text', value: "" } ] } ] }, null, "\t" ), 
				rows: 1, 
				style: 'display:none'
			}) + `<div class="button small secondary" onClick="$P().editParamToolset()"><i class="mdi mdi-code-json">&nbsp;</i><span>Edit JSON...</span></div>`,
			caption: 'Enter JSON data describing the toolset.  [Learn More](#Docs/plugins/toolset)'
		});
		
		// bucket menu
		html += this.getFormRow({
			id: 'd_epa_bucket_id',
			label: 'Storage Bucket:',
			content: this.getFormMenuSingle({
				id: 'fe_epa_bucket_id',
				title: 'Select Storage Bucket',
				options: app.buckets,
				value: param.bucket_id || '',
				default_icon: 'pail-outline'
			}),
			caption: 'Select a Storage Bucket that contains the menu items as a JSON array.  [Learn More](#Docs/plugins/bucket-menu)'
		});
		html += this.getFormRow({
			id: 'd_epa_bucket_path',
			label: 'Data Path:',
			content: this.getFormText({
				id: 'fe_epa_bucket_path',
				spellcheck: 'false',
				autocomplete: 'off',
				class: 'monospace',
				value: param.bucket_path || ''
			}),
			caption: 'Optionally enter a `dot.delimited.path` to the array within the bucket data record.  If omitted, the array should be at the top-level of the bucket data.'
		});
		
		// system menu
		html += this.getFormRow({
			id: 'd_epa_list_id',
			label: 'System Menu:',
			content: this.getFormMenuSingle({
				id: 'fe_epa_list_id',
				title: 'Select System List',
				options: this.getSystemListMenuItems(),
				value: param.list_id || '',
				default_icon: ''
			}),
			caption: 'Select an internal list of items to populate the system menu.  No item will be selected by default.  [Learn More](#Docs/plugins/system-menu)'
		});
		
		// caption
		html += this.getFormRow({
			id: 'd_epa_caption',
			label: 'Caption:',
			content: this.getFormTextarea({
				id: 'fe_epa_caption',
				rows: 3,
				spellcheck: 'false',
				autocomplete: 'off',
				value: param.caption || ''
			}),
			caption: 'Optionally enter a caption for the parameter, which will be displayed below it.'
		});
		
		// multiple
		html += this.getFormRow({
			id: 'd_epa_multiple',
			label: 'Menu Options:',
			content: this.getFormCheckbox({
				id: 'fe_epa_multiple',
				label: 'Multi-Select Menu',
				checked: !!param.multiple
			}),
			caption: 'Check this box to enable multi-select in the menu (param value will be an array).'
		});
		
		// required
		html += this.getFormRow({
			id: 'd_epa_required',
			label: 'Enforce:',
			content: this.getFormCheckbox({
				id: 'fe_epa_required',
				label: 'Value Required',
				checked: !!param.required
			}),
			caption: 'Check this box to require a value in order to continue.'
		});
		
		// admin lock
		html += this.getFormRow({
			id: 'd_epa_locked',
			label: 'Security:',
			content: this.getFormCheckbox({
				id: 'fe_epa_locked',
				label: 'Administrator Locked',
				checked: !!param.locked
			}),
			caption: 'Check this box to disallow changes from the event editor and API (except for administrators).'
		});
		
		html += '</div>';
		Dialog.confirm( title, html, btn, function(result) {
			if (!result) return;
			app.clearError();
			
			// start a fresh param object so we don't taint the original on errors
			param = {};
			param.type = $('#fe_epa_type').val();
			
			param.id = $('#fe_epa_id').val().trim();
			if (!param.id.length && (param.type == 'group')) param.id = get_short_id('d');
			if (!param.id.length) return app.badField('#fe_epa_id', "The ID field is required.");
			if (!param.id.match(/^[\w\-\.]+$/)) return app.badField('#fe_epa_id', `The ID field must contain only alphanumerics, underscore, dash and period.`);
			if (!param.id.match(/^[A-Za-z_]/)) return app.badField('#fe_epa_id', `The ID field must begin with an alpha character or underscore.`);
			if (param.id.match(app.MATCH_BAD_KEY)) return app.badField('#fe_epa_id', `The ID field is invalid (reserved word).`);
			
			// check for ID collisions!  must consider NEW and EDIT modes
			if (idx == -1) {
				if (find_object(self.params, { id: param.id })) return app.badField('#fe_epa_id', "That ID is already in use.");
			}
			else {
				if ((param.id != old_param.id) && find_object(self.params, { id: param.id })) return app.badField('#fe_epa_id', "That ID is already in use.");
			}
			
			param.title = strip_html( $('#fe_epa_title').val().trim() );
			if (!param.title.length) return app.badField('#fe_epa_title', "The Title field is required.");
			
			param.caption = $('#fe_epa_caption').val();
			param.locked = !!$('#fe_epa_locked').is(':checked');
			
			switch (param.type) {
				case 'text':
					param.value = $('#fe_epa_value_text').val();
					param.variant = $('#fe_epa_text_variant').val();
					param.required = !!$('#fe_epa_required').is(':checked');
					if (param.variant == 'number') {
						if (!param.value.length) param.value = null;
						else param.value = parseFloat(param.value) || 0;
						
						param.range = $('#fe_epa_value_range').val().trim();
						if (param.range && !param.range.replace(/\s+/g, '').match(/^(-?\d*\.?\d+)-(-?\d*\.?\d+)\/(any|-?\d*\.?\d+)$/i)) {
							return app.badField('#fe_epa_value_range', "The range format is invalid.  Please use: MIN - MAX / STEP.");
						}
					}
					param.regex = $('#fe_epa_value_regex').val().trim();
				break;
				
				case 'textarea':
					param.value = $('#fe_epa_value_textarea').val();
					param.required = !!$('#fe_epa_required').is(':checked');
					param.regex = $('#fe_epa_value_regex').val().trim();
				break;
				
				case 'code':
					param.value = $('#fe_epa_value_code').val();
					param.required = !!$('#fe_epa_required').is(':checked');
					param.regex = $('#fe_epa_value_regex').val().trim();
				break;
				
				case 'json':
					try { param.value = JSON.parse( $('#fe_epa_value_json').val() ); }
					catch (e) { param.value = {}; }
				break;
				
				case 'checkbox':
					param.value = !!$('#fe_epa_value_checkbox').is(':checked');
					delete param.required;
				break;
				
				case 'select':
					param.value = $('#fe_epa_value_select').val();
					param.multiple = !!$('#fe_epa_multiple').is(':checked');
					delete param.required;
				break;
				
				case 'bucket':
					param.bucket_id = $('#fe_epa_bucket_id').val();
					if (!param.bucket_id) return app.badField('#fe_epa_bucket_id', "Please select a storage bucket containing the menu items.");
					param.bucket_path = $('#fe_epa_bucket_path').val();
					param.multiple = !!$('#fe_epa_multiple').is(':checked');
					delete param.required;
				break;
				
				case 'system':
					param.list_id = $('#fe_epa_list_id').val();
					param.multiple = !!$('#fe_epa_multiple').is(':checked');
					param.required = !!$('#fe_epa_required').is(':checked');
				break;
				
				case 'hidden':
					param.value = $('#fe_epa_value_hidden').val();
					delete param.required;
				break;
				
				case 'toolset':
					try { param.data = JSON.parse( $('#fe_epa_value_toolset').val() ); }
					catch (err) { return app.doError("Failed to parse toolset JSON: " + err); }
					
					// validate tools (control types, etc.)
					if (!self.validateToolsetData(param, self.params)) return false;
					
					delete param.required;
					delete param.value;
					delete param.locked;
				break;
				
				case 'group':
					delete param.required;
					delete param.value;
					delete param.locked;
				break;
			} // switch param.type
			
			if (param.regex) try { new RegExp(param.regex); }
			catch (err) { return app.badField('#fe_epa_value_regex', "Invalid regular expression: " + err); }
			
			// validate default value with regex
			if (param.regex && str_value(param.value).length && !str_value(param.value).match( new RegExp(param.regex) )) {
				return app.badField('#fe_epa_value_' + param.type, "The default value does not match the validation pattern.");
			}
			
			if (param.type != 'text') delete param.variant;
			if (param.type != 'toolset') delete param.data;
			if (!show_lock) delete param.locked;
			
			// see if we need to add or replace
			if (idx == -1) {
				self.params.push(param);
			}
			else {
				self.params[idx] = param;
			}
			
			Dialog.hide();
			self.renderParamEditor();
			self.triggerEditChange();
		} ); // Dialog.confirm
		
		$('#fe_epa_text_variant').on('change', function() {
			var new_type = $('#fe_epa_type').val();
			var new_variant = $('#fe_epa_text_variant').val();
			$('#d_epa_value_range').toggle( (new_type == 'text') && (new_variant == 'number') );
			Dialog.autoResize();
		}); // type change
		
		var change_param_type = function(new_type) {
			$('#d_epa_value_text, #d_epa_value_textarea, #d_epa_value_regex, #d_epa_value_code, #d_epa_value_json, #d_epa_value_checkbox, #d_epa_value_select, #d_epa_value_hidden, #d_epa_value_toolset, #d_epa_bucket_id, #d_epa_bucket_path, #d_epa_list_id').hide();
			$('#d_epa_value_' + new_type).show();
			$('#d_epa_value_regex').toggle( !!new_type.match(/^(text|textarea|code)$/) );
			$('#d_epa_id').toggle( !new_type.match(/^(group)$/) );
			$('#d_epa_required').toggle( !!new_type.match(/^(text|textarea|code|system)$/) );
			$('#d_epa_text_variant').toggle( !!new_type.match(/^(text)$/) );
			$('#d_epa_value_range').toggle( (new_type == 'text') && ($('#fe_epa_text_variant').val() == 'number') );
			$('#d_epa_locked').toggle( !new_type.match(/^(toolset|group)$/) && show_lock );
			$('#d_epa_bucket_id, #d_epa_bucket_path').toggle( !!new_type.match(/^(bucket)$/) );
			$('#d_epa_list_id').toggle( !!new_type.match(/^(system)$/) );
			$('#d_epa_multiple').toggle( !!new_type.match(/^(select|bucket|system)$/) );
			Dialog.autoResize();
		}; // change_action_type
		
		change_param_type(param.type);
		
		$('#fe_epa_type').on('change', function() {
			change_param_type( $(this).val() );
		}); // type change
		
		if (idx == -1) $('#fe_epa_id').focus();
		
		SingleSelect.init( $('#fe_epa_type, #fe_epa_text_variant, #fe_epa_bucket_id, #fe_epa_list_id') );
		Dialog.autoResize();
	}
	
	edit_default_code_param() {
		// popup code editor for code param
		this.editCodeAuto({
			title: "Edit Default Code", 
			code: $('#fe_epa_value_code').val(), 
			editor_config: {
				lineNumbers: true
			},
			callback: function(new_value) {
				$('#fe_epa_value_code').val( new_value );
			}
		});
	}
	
	edit_default_json_param() {
		// popup code editor for json param
		this.editCodeAuto({
			title: "Edit Default JSON", 
			code: $('#fe_epa_value_json').val(), 
			format: 'json',
			callback: function(new_value) {
				$('#fe_epa_value_json').val( new_value );
			}
		});
	}
	
	getNiceSystemList(list_id) {
		// get formatted list title with icon
		var item = find_object( this.getSystemListMenuItems(), { id: list_id } );
		if (!item) return '(None)';
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(item.title) + '">';
		var icon = '<i class="mdi mdi-' + item.icon + '"></i>';
		
		html += icon + item.title;
		html += '</span>';
		
		return html;
	}
	
	getSystemListMenuItems() {
		// get menu of all lists (excluding a few)
		var items = config.ui.list_list.filter( function(item) {
			return !item.id.match(/^(api_keys|secrets)$/);
		} );
		
		items = items.concat([
			{
				"id": "servers",
				"title": "Servers",
				"icon": "router-network"
			},
			{
				"id": "groups",
				"title": "Groups",
				"icon": "server-network"
			},
			{
				"id": "targets",
				"title": "Targets",
				"icon": "lan"
			},
			{
				"id": "algos",
				"title": "Algorithms",
				"icon": "dice-5-outline"
			},
			{
				"id": "icons",
				"title": "Icons",
				"icon": "emoticon-happy-outline"
			}
		]);
		
		sort_by( items, 'title' );
		return items;
	}
	
	getSystemMenuItems(list_id, multi) {
		// get items for menu given list id
		var items = [];
		var list_def = find_object( config.ui.list_list, { id: list_id } );
		
		switch (list_id) {
			case 'events':
				items = this.getCategorizedEvents();
			break;
			
			case 'servers':
				items = this.getCategorizedServers(true);
			break;
			
			case 'targets':
				items = [].concat(
					this.buildOptGroup(app.groups, "Groups:", 'server-network'),
					this.buildServerOptGroup("Servers:", 'router-network')
				);
			break;
			
			case 'algos':
				items = config.ui.event_target_algo_menu.concat(
					this.buildOptGroup( app.monitors, "Least Monitor Value:", 'chart-line', 'monitor:' )
				);
			break;
			
			case 'users':
				items = app.users.map( function(user) { return { id: user.username, title: user.full_name, icon: user.icon || 'account' }; } );
			break;
			
			case 'icons':
				items = iconFontNames.map( function(name) { return { id: name, title: name, icon: name }; } );
			break;
			
			default: 
				if (list_def && app[list_id]) {
					items = app[list_id].map( function(item) { return { id: item.id, title: item.title, icon: item.icon || list_def.icon }; } );
				}
				else items = app[list_id] || []; 
			break;
		}
		
		if (!multi) items.unshift({ "id": "", "title": "(None)" });
		return items;
	}
	
	deleteParam(idx) {
		// delete selected param
		this.params.splice( idx, 1 );
		this.renderParamEditor();
		this.triggerEditChange();
	}
	
	validateToolsetData(param, params) {
		// ensure toolset data is properly formatted
		var data = param.data;
		var err_prefix = "Toolset Data Error: ";
		
		if (!data) return app.doError(err_prefix + "Toolset has no data property.");
		if (!data.tools) return app.doError(err_prefix + "Top-level tools data property is missing.");
		if (!data.tools.length) return app.doError(err_prefix + "No tools specified in toolset (at least one is required).");
		
		var is_valid = true;
		var err_msg = "";
		var ids = {};
		
		data.tools.forEach( function(tool, idx) {
			if (!is_valid) return;
			
			// id
			if (!tool.id) { err_msg = `Tool #${idx+1} is missing an ID.`; is_valid = false; return; }
			if (typeof(tool.id) != 'string') { err_msg = `Tool #${idx+1} ID is not a string.`; is_valid = false; return; }
			if (!tool.id.match(/^[\w\-\.]+$/)) { err_msg = `Tool #${idx+1} ID must contain only alphanumerics, underscore, dash and period.`; is_valid = false; return; }
			if (!tool.id.match(/^[A-Za-z_]/)) { err_msg = `Tool #${idx+1} ID must begin with an alpha character or underscore.`; is_valid = false; return; }
			if (tool.id.match(app.MATCH_BAD_KEY)) { err_msg = `Tool '${tool.id}' ID is invalid (reserved word).`; is_valid = false; return; }
			
			if (ids[tool.id]) { err_msg = `Tool ID '${tool.id}' is duplicated (each must be unique).`; is_valid = false; return; }
			ids[tool.id] = 1;
			
			// title
			if (!tool.title || !tool.title.length) { err_msg = `Tool '${tool.id}' is missing a title.`; is_valid = false; return; }
			if (typeof(tool.title) != 'string') { err_msg = `Tool '${tool.id}' title is not a string.`; is_valid = false; return; }
			if (tool.title.match(/[<>]/)) { err_msg = `Tool '${tool.id}' title contains invalid characters.`; is_valid = false; return; }
			
			// description
			if ('description' in tool) {
				if (typeof(tool.description) != 'string') { err_msg = `Tool '${tool.id}' description is not a string.`; is_valid = false; return; }
				if (tool.description.match(/[<>]/)) { err_msg = `Tool '${tool.id}' description contains invalid characters.`; is_valid = false; return; }
			}
			
			// fields
			if (!tool.fields) tool.fields = [];
			if (!Array.isArray(tool.fields)) { err_msg = `Tool '${tool.id}' fields is not an array.`; is_valid = false; return; }
			
			var fids = {};
			
			tool.fields.forEach( function(field, idx) {
				if (!is_valid) return;
				
				// id
				if (!field.id) { err_msg = `Tool '${tool.id}' field #${idx+1} is missing an ID.`; is_valid = false; return; }
				if (typeof(field.id) != 'string') { err_msg = `Tool '${tool.id}' field #${idx+1} ID is not a string.`; is_valid = false; return; }
				if (!field.id.match(/^[\w\-\.]+$/)) { err_msg = `Tool '${tool.id}' field #${idx+1} ID must contain only alphanumerics, underscore, dash and period.`; is_valid = false; return; }
				if (field.id.match(app.MATCH_BAD_KEY)) { err_msg = `Tool '${tool.id}' field '${field.id}' ID is invalid (reserved word).`; is_valid = false; return; }
				if (field.id == param.id) { err_msg = `Tool '${tool.id}' field '${field.id}' ID is invalid (cannot reuse toolset param ID).`; is_valid = false; return; }
				
				if (fids[field.id]) { err_msg = `Tool '${tool.id}' field ID '${field.id}' is duplicated (each must be unique per tool).`; is_valid = false; return; }
				fids[field.id] = 1;
				
				if (find_object(params, { id: field.id })) { err_msg = `Tool '${tool.id}' field ID '${field.id}' is already in use as a parameter.`; is_valid = false; return; }
				
				// title
				if (!field.title || !field.title.length) { err_msg = `Tool '${tool.id}' field '${field.id}' is missing a title.`; is_valid = false; return; }
				if (typeof(field.title) != 'string') { err_msg = `Tool '${tool.id}' field '${field.id}' title is not a string.`; is_valid = false; return; }
				if (field.title.match(/[<>]/)) { err_msg = `Tool '${tool.id}' field '${field.id}' title contains invalid characters.`; is_valid = false; return; }
				
				// type
				if (!field.type || !field.type.length) { err_msg = `Tool '${tool.id}' field '${field.id}' is missing a type.`; is_valid = false; return; }
				if (typeof(field.type) != 'string') { err_msg = `Tool '${tool.id}' field '${field.id}' type is not a string.`; is_valid = false; return; }
				if (!field.type.match(/^(checkbox|code|json|hidden|select|text|textarea)$/)) { err_msg = `Tool '${tool.id}' field '${field.id}' type is invalid.`; is_valid = false; return; }
				
				// variant
				if ((field.type == 'text') && field.variant) {
					if (typeof(field.variant) != 'string') { err_msg = `Tool '${tool.id}' field '${field.id}' variant is not a string.`; is_valid = false; return; }
					if (!find_object(config.ui.text_field_variants, { id: field.variant })) { err_msg = `Tool '${tool.id}' field '${field.id}' variant is invalid.`; is_valid = false; return; }
				}
				
				// caption
				if (field.caption) {
					if (typeof(field.caption) != 'string') { err_msg = `Tool '${tool.id}' field '${field.id}' caption is not a string.`; is_valid = false; return; }
					if (field.caption.match(/[<>]/)) { err_msg = `Tool '${tool.id}' field '${field.id}' caption contains invalid characters.`; is_valid = false; return; }
				}
				
				// value
				if (!('value' in field)) { err_msg = `Tool '${tool.id}' field '${field.id}' is missing a value.`; is_valid = false; return; }
				if (field.type == 'checkbox') {
					if (typeof(field.value) != 'boolean') { err_msg = `Tool '${tool.id}' field '${field.id}' has an invalid checkbox value (must be a boolean).`; is_valid = false; return; }
				}
				else if (field.type == 'json') {
					if (typeof(field.value) != 'object') { err_msg = `Tool '${tool.id}' field '${field.id}' has an invalid JSON value (must be an object).`; is_valid = false; return; }
				}
				else if ((field.type == 'text') && (field.variant == 'number')) {
					if ((typeof(field.value) != 'number') && (field.value !== null)) { 
						err_msg = `Tool '${tool.id}' field '${field.id}' has an invalid numeric value (must be a number or null).`; 
						is_valid = false; 
						return; 
					}
				}
				else {
					if (typeof(field.value) != 'string') { err_msg = `Tool '${tool.id}' field '${field.id}' has an invalid text value (must be a string).`; is_valid = false; return; }
				}
				
				// regex
				if (field.regex) try { new RegExp(field.regex); }
				catch (err) { err_msg = `Tool '${tool.id}' field '${field.id}' has an invalid regular expression: ${err}`; is_valid = false; return; }
			}); // foreach field
		} ); // foreach tool
		
		if (!is_valid) return app.doError( err_prefix + err_msg );
		else return true;
	}
	
	editParamToolset() {
		// popup code editor to edit toolset JSON
		var elem_id = 'fe_epa_value_toolset';
		var elem_value = $('#' + elem_id).val();
		var title = 'Edit Toolset JSON';
		
		this.editCodeAuto({
			title: title, 
			code: elem_value, 
			format: 'json',
			callback: function(new_value) {
				$('#' + elem_id).val( new_value );
			}
		});
	}
	
	getParamEditor(fields, params, explore) {
		// get HTML for generic param editor
		// { "id":"script", "type":"textarea", "title":"Script Source", "value": "#!/bin/sh\n\n# Enter your shell script code here" },
		var self = this;
		var html = '';
		
		if (!fields || !fields.length) return '(No configurable parameters defined.)';
		
		var explore_start = '';
		var explore_end = '';
		if (explore) {
			explore_start = `<div class="form_row_compact"><div>`;
			explore_end = `</div><div class="form_suffix_icon mdi mdi-database-search-outline" title="Open Job Data Explorer..." onClick="$P().openJobDataExplorer(this)"></div></div>`;
		}
		
		var in_group = false;
		
		fields.forEach( function(param) {
			var elem_id = 'fe_uf_' + param.id;
			var elem_value = (param.id in params) ? params[param.id] : param.value;
			// Keep legacy or directly imported valueless fields blank in the UI.
			if (typeof(elem_value) == 'undefined') elem_value = '';
			var elem_dis = (param.locked && !app.isAdmin()) ? 'disabled' : undefined;
			var elem_icon = config.ui.control_type_icons[param.type];
			if (param.type == 'hidden') return;
			
			if (param.type == 'group') {
				if (in_group) html += `</fieldset>`;
				html += `<fieldset class="info_fieldset">`;
				html += `<legend>${strip_html(param.title)}</legend>`;
				if (param.caption) html += `<div class="tool_desc">${renderMarkdownText(param.caption, true)}</div>`;
				in_group = true;
				return;
			}
			
			// toolset breaks out of a previous group
			if ((param.type == 'toolset') && in_group) { html += `</fieldset>`; in_group = false; }
			
			if (param.type != 'checkbox') {
				if (elem_dis) html += '<div class="info_label" style="color:var(--red)"><i class="mdi mdi-lock">&nbsp;</i>' + param.title + ' (Admin Locked)</div>';
				else html += '<div class="info_label">' + param.title + '</div>';
			}
			
			html += '<div class="info_value" aria-label="' + param.title + '">';
			
			switch (param.type) {
				case 'text':
					var text_args = { 
						id: elem_id, 
						type: param.variant || 'text', 
						value: '' + elem_value, 
						class: 'monospace', 
						disabled: elem_dis, 
						autocomplete: 'off',
						spellcheck: 'false'
					};
					if (param.variant == 'number') {
						text_args.step = 'any';
						if (param.range && String(param.range).replace(/\s+/g, '').match(/^(-?\d*\.?\d+)-(-?\d*\.?\d+)\/(any|-?\d*\.?\d+)$/i)) {
							text_args.min = RegExp.$1;
							text_args.max = RegExp.$2;
							text_args.step = RegExp.$3;
						}
						if (elem_value === null) text_args.value = '';
					}
					if (!param.variant || param.variant.match(/^(password|text|tel)$/)) {
						// only show explorer icon for non-validating text variants
						html += explore_start + self.getFormText(text_args) + explore_end;
					}
					else {
						html += self.getFormText(text_args);
					}
				break;
				
				case 'textarea':
					html += explore_start + self.getFormTextarea({ 
						id: elem_id, 
						value: elem_value, 
						rows: 5, 
						class: 'monospace', 
						disabled: elem_dis,
						spellcheck: 'false',
						onkeydown: "captureTabs(this, event)"
					}) + explore_end;
				break;
				
				case 'code':
					html += self.getFormTextarea({ id: elem_id, value: elem_value, rows: 1, disabled: elem_dis, style: 'display:none', 'data-title': param.title });
					if (elem_dis) {
						html += '<div class="button small danger" onClick="$P().viewParamCode(\'' + param.id + '\')"><i class="mdi mdi-code-json">&nbsp;</i>View Code...</div>';
					}
					else {
						html += '<div class="button small secondary" onClick="$P().editParamCode(\'' + param.id + '\')"><i class="mdi mdi-text-box-edit-outline">&nbsp;</i>Edit Code...</div>';
					}
				break;
				
				case 'json':
					if (typeof(elem_value) == 'object') elem_value = JSON.stringify(elem_value, null, "\t");
					html += self.getFormTextarea({ id: elem_id, value: elem_value, rows: 1, disabled: elem_dis, style: 'display:none', 'data-title': param.title, 'data-format': 'json' });
					if (elem_dis) {
						html += '<div class="button small danger" onClick="$P().viewParamCode(\'' + param.id + '\')"><i class="mdi mdi-code-json">&nbsp;</i>View JSON...</div>';
					}
					else {
						html += '<div class="button small secondary" onClick="$P().editParamCode(\'' + param.id + '\')"><i class="mdi mdi-text-box-edit-outline">&nbsp;</i>Edit JSON...</div>';
					}
				break;
				
				case 'checkbox':
					html += self.getFormCheckbox({ id: elem_id, label: param.title, checked: !!elem_value, disabled: elem_dis });
				break;
				
				case 'select':
					if (param.multiple) {
						elem_value = (param.id in params) ? always_array(params[param.id]) : [];
						html += self.getFormMenuMulti({ id: elem_id, values: elem_value, options: self.csvToMenuItems(param.value), disabled: elem_dis, title: param.title, placeholder: '(None)', 'data-hold': 1, 'data-select-all': 1 });
					}
					else {
						elem_value = (param.id in params) ? always_string(params[param.id]) : '';
						html += self.getFormMenuSingle({ id: elem_id, value: elem_value, options: self.csvToMenuItems(param.value), disabled: elem_dis, title: param.title });
					}
				break;
				
				case 'bucket':
					var bucket = find_object( app.buckets, { id: param.bucket_id } );
					if (bucket) {
						if (param.multiple) {
							elem_value = (param.id in params) ? always_array(params[param.id]) : [];
							var menu_opts = self.getBucketMenuItems(bucket.id, param.bucket_path, elem_id, elem_value);
							html += self.getFormMenuMulti({ id: elem_id, values: elem_value, options: menu_opts, disabled: elem_dis, title: param.title, placeholder: '(None)', 'data-hold': 1, 'data-select-all': 1 });
						}
						else {
							elem_value = (param.id in params) ? always_string(params[param.id]) : '';
							var menu_opts = self.getBucketMenuItems(bucket.id, param.bucket_path, elem_id, elem_value);
							html += self.getFormMenuSingle({ id: elem_id, value: elem_value, options: menu_opts, disabled: elem_dis, title: param.title });
						}
					}
					else {
						html += `<input type="hidden" id="${elem_id}" value="">(Bucket Not Found)`;
					}
				break;
				
				case 'system':
					if (param.multiple) {
						elem_value = (param.id in params) ? always_array(params[param.id]) : [];
						html += self.getFormMenuMulti({ id: elem_id, value: elem_value, options: self.getSystemMenuItems(param.list_id, 'multi'), disabled: elem_dis, title: param.title, placeholder: '(None)', 'data-hold': 1, 'data-select-all': 1 });
					}
					else {
						elem_value = (param.id in params) ? always_string(params[param.id]) : '';
						html += self.getFormMenuSingle({ id: elem_id, value: elem_value, options: self.getSystemMenuItems(param.list_id), disabled: elem_dis, title: param.title });
					}
				break;
				
				case 'toolset':
					var data = param.data || { tools: [] };
					if (!data.tools) data.tools = [];
					var tools = data.tools;
					if (!tools.length) {
						tools.push( { id: '', title: 'No Tools', description: 'No tools defined in toolset.', fields: [] } );
						elem_dis = true;
					}
					
					var default_tool_id = data.default || tools[0].id;
					elem_value = (param.id in params) ? params[param.id] : default_tool_id;
					
					// make sure tool exists (plugin may have changed), default to first tool
					var tool = find_object( tools, { id: elem_value } );
					if (!tool) {
						tool = tools[0];
						elem_value = tool.id;
					}
					
					// store toolset data hidden in the DOM, so changeParamTool can get access to it
					html += self.getFormTextarea({ id: elem_id + '_xy_tooldata', value: JSON.stringify(data), rows: 1, style: 'display:none' });
					
					html += self.getFormMenuSingle({ 
						id: elem_id, 
						value: elem_value, 
						options: tools, 
						disabled: elem_dis, 
						title: param.title,
						onChange: `$P().changeParamTool('${param.id}',${explore})`
					});
					
					if (param.caption) html += '<div class="info_caption">' + renderMarkdownText(param.caption, true) + '</div>';
					
					html += `<fieldset id="fs_toolset_${param.id}" class="info_fieldset">`;
					html += `<legend>${strip_html(tool.title)}</legend>`;
					if (tool.description) html += `<div class="tool_desc">${renderMarkdownText(tool.description, true)}</div>`;
					if (tool.fields && tool.fields.length) html += self.getParamEditor(tool.fields, params, explore);
					html += `</fieldset>`;
				break;
				
			} // switch type
			
			if (param.type != 'toolset') {
				if (param.caption) html += '<div class="info_caption">' + renderMarkdownText(param.caption, true) + '</div>';
				else if (elem_dis) html += '<div class="info_caption">This field is locked, and only editable by administrators.</div>';
			}
			
			html += '</div>';
		} ); // foreach param
		
		if (in_group) html += `</fieldset>`;
		
		return html;
	}
	
	changeParamTool(param_id, explore = false) {
		// change tool in toolset, redraw fields
		var elem_id = 'fe_uf_' + CSS.escape(param_id);
		var elem_value = $('#' + elem_id).val();
		
		var data = JSON.parse( $('#' + elem_id + '_xy_tooldata').val() );
		var tool = find_object( data.tools, { id: elem_value } );
		if (!tool) return; // sanity
		
		var $fieldset = $(`#fs_toolset_${CSS.escape(param_id)}`);
		var html = '';
		
		html += `<legend>${strip_html(tool.title)}</legend>`;
		if (tool.description) html += `<div class="tool_desc">${renderMarkdownText(tool.description, true)}</div>`;
		if (tool.fields && tool.fields.length) html += this.getParamEditor(tool.fields, {}, explore);
		
		$fieldset.html(html).buttonize();
	}
	
	viewParamCode(param_id) {
		// show param code (no editing)
		var elem_id = 'fe_uf_' + CSS.escape(param_id);
		var elem_value = $('#' + elem_id).val();
		var title = $('#' + elem_id).data('title') + ' (View Only)';
		
		this.viewCodeAuto(title, elem_value);
	}
	
	editParamCode(param_id) {
		// open editor for code plugin param
		var self = this;
		var elem_id = 'fe_uf_' + CSS.escape(param_id);
		var elem_value = $('#' + elem_id).val();
		var title = $('#' + elem_id).data('title');
		var format = $('#' + elem_id).data('format') || '';
		
		this.editCodeAuto({
			title: title, 
			code: elem_value, 
			format: format,
			editor_config: {
				lineNumbers: true
			},
			callback: function(new_value) {
				$('#' + elem_id).val( new_value );
				if (!Dialog.active) self.triggerEditChange();
			}
		});
	}
	
	getParamValues(fields, validate = true) {
		// get all values for params hash
		var self = this;
		var params = {};
		var is_valid = true;
		if (!fields || !fields.length) return {}; // none defined
		
		fields.forEach( function(param) {
			if (!is_valid) return;
			var elem_sel = '#fe_uf_' + CSS.escape(param.id);
			
			if (param.type == 'hidden') params[ param.id ] = param.value;
			else if (param.type == 'checkbox') params[ param.id ] = !!$(elem_sel).is(':checked');
			else if (param.type == 'toolset') {
				var tool_id = params[ param.id ] = $(elem_sel).val();
				
				if (!param.data || !param.data.tools) return; // sanity
				var tool = find_object( param.data.tools, { id: tool_id } );
				if (!tool) return; // sanity
				
				var tool_values = self.getParamValues(tool.fields || [], validate);
				if (!tool_values) { is_valid = false; return; } // invalid
				
				merge_hash_into( params, tool_values );
			}
			else {
				params[ param.id ] = $(elem_sel).val();
				if (param.required && !params[ param.id ].length && validate) {
					app.badField(elem_sel, "The &ldquo;" + param.title + "&rdquo; field is required.");
					is_valid = false;
				}
				else if (validate && param.variant && !param.variant.match(/^(password|text|tel)$/) && !$(elem_sel)[0].validity.valid) {
					app.badField(elem_sel, "The &ldquo;" + param.title + "&rdquo; field is invalid.");
					is_valid = false;
				}
				else if (param.type == 'json') {
					try { params[ param.id ] = JSON.parse( params[param.id] ); }
					catch (err) {
						app.badField(elem_sel, "The &ldquo;" + param.title + "&rdquo; field is invalid.");
						is_valid = false;
					}
				}
				else if (param.variant == 'number') {
					if (param.required || params[ param.id ].length) {
						params[ param.id ] = parseFloat( params[ param.id ] );
						if (isNaN(params[ param.id ])) {
							app.badField(elem_sel, "The &ldquo;" + param.title + "&rdquo; field is invalid.");
							is_valid = false;
						} // NaN
					} // required or has length
					else params[ param.id ] = null;
				} // number
				
				if (param.regex && str_value(params[ param.id ]).length && !str_value(params[ param.id ]).match( new RegExp(param.regex) )) {
					app.badField(elem_sel, "The &ldquo;" + param.title + "&rdquo; field is invalid.");
					is_valid = false;
				}
			} // textish
		});
		
		return is_valid ? params : false;
	}
	
	getTriggerDisplayArgs(item) {
		// prep trigger item for display
		var nice_icon = '';
		var alt_icon = '';
		var nice_type = '';
		var alt_type = '';
		var nice_desc = '';
		var short_desc = '';
		
		var menu_item = find_object( config.ui.event_trigger_type_menu, { id: item.type } );
		if (menu_item) alt_icon = menu_item.icon;
		
		switch (item.type) {
			case 'schedule':
				nice_icon = '<i class="mdi mdi-calendar-clock"></i>';
				nice_type = 'Schedule';
				short_desc = summarize_event_timing(item);
				nice_desc = '<i class="mdi mdi-update">&nbsp;</i><b>Recurring:</b> ' + short_desc;
				
				// find actual sub-type based on schedule trigger params
				var trigger = item;
				var tmode = 'hourly';
				if (trigger.years && trigger.years.length) tmode = 'custom';
				else if (trigger.months && trigger.months.length && trigger.weekdays && trigger.weekdays.length) tmode = 'custom';
				else if (trigger.days && trigger.days.length && trigger.weekdays && trigger.weekdays.length) tmode = 'custom';
				else if (trigger.months && trigger.months.length) tmode = 'yearly';
				else if (trigger.weekdays && trigger.weekdays.length) tmode = 'weekly';
				else if (trigger.days && trigger.days.length) tmode = 'monthly';
				else if (trigger.hours && trigger.hours.length) tmode = 'daily';
				else if (trigger.minutes && trigger.minutes.length) tmode = 'hourly';
				
				menu_item = find_object( config.ui.event_trigger_type_menu, { id: tmode } );
				alt_icon = menu_item.icon;
			break;
			
			case 'interval':
				nice_icon = '<i class="mdi mdi-calendar-clock"></i>';
				nice_type = 'Schedule';
				alt_type = 'Interval';
				short_desc = get_text_from_seconds(item.duration || 0, true, false);
				nice_desc = '<i class="mdi mdi-timer-sand">&nbsp;</i><b>Interval:</b> ' + get_text_from_seconds(item.duration || 0, false, false);
			break;
			
			case 'startup':
				nice_icon = '<i class="mdi mdi-calendar-clock"></i>';
				nice_type = 'Schedule';
				alt_type = 'System';
				nice_desc = '<i class="mdi mdi-desktop-classic">&nbsp;</i>Run at Startup';
				short_desc = "Run at Startup";
			break;
			
			case 'single':
				nice_icon = '<i class="mdi mdi-calendar-clock"></i>';
				nice_type = 'Schedule';
				alt_type = 'Single Shot';
				short_desc = summarize_event_timing(item);
				nice_desc = '<i class="mdi mdi-alarm-check">&nbsp;</i><b>Single Shot:</b> ' + short_desc;
			break;
			
			case 'manual':
				nice_icon = '<i class="mdi mdi-gesture-tap-button"></i>';
				nice_type = 'On-Demand';
				nice_desc = '<i class="mdi mdi-run-fast">&nbsp;</i>Manual Run';
				short_desc = "Manual Run";
			break;
			
			case 'magic':
				nice_icon = '<i class="mdi mdi-gesture-tap-button"></i>';
				nice_type = 'On-Demand';
				nice_desc = '<i class="mdi mdi-link-variant">&nbsp;</i>Magic Link';
				short_desc = "Magic Link";
			break;
			
			case 'keyboard':
				nice_icon = '<i class="mdi mdi-gesture-tap-button"></i>';
				nice_type = 'On-Demand';
				alt_type = 'Keyboard';
				nice_desc = '<i class="mdi mdi-keyboard-outline">&nbsp;</i><b>Keyboard:</b> ' + this.getShortHotKeyListText(item.keys || []);
				short_desc = this.getShortHotKeyListText(item.keys || []);
			break;
			
			case 'activity':
				nice_icon = '<i class="mdi mdi-gesture-tap-button"></i>';
				nice_type = 'On-Demand';
				alt_type = 'Activity';
				var len = (item.activities || []).length;
				nice_desc = '<i class="mdi mdi-history">&nbsp;</i><b>Activity:</b> ' + commify(len) + ' ' + pluralize('item', len);
				short_desc = commify(len) + ' ' + pluralize('item', len);
			break;
			
			case 'catchup':
				nice_icon = '<i class="mdi mdi-cog-outline"></i>';
				nice_type = alt_type = 'Modifier';
				nice_desc = '<i class="mdi mdi-calendar-refresh-outline">&nbsp;</i>Catch-Up';
				short_desc = "Catch-Up";
			break;
			
			case 'nth':
				nice_icon = '<i class="mdi mdi-cog-outline"></i>';
				nice_type = alt_type = 'Modifier';
				nice_desc = '<i class="mdi mdi-transit-skip">&nbsp;</i>Run Every ' + format_ordinal(item.every);
				short_desc = "Every " + format_ordinal(item.every);
			break;
			
			case 'range':
				nice_icon = '<i class="mdi mdi-cog-outline"></i>';
				nice_type = 'Modifier';
				alt_type = 'Range';
				short_desc = (item.start && item.end && (item.end > item.start)) ? get_text_from_seconds( item.end - item.start, true, true ) : this.summarizeTimingRange(item);
				nice_desc = '<i class="mdi mdi-calendar-range-outline">&nbsp;</i><b>Range:</b> ' + this.summarizeTimingRange(item);
			break;
			
			case 'blackout':
				nice_icon = '<i class="mdi mdi-cog-outline"></i>';
				nice_type = 'Modifier';
				alt_type = 'Blackout';
				short_desc = (item.start && item.end && (item.end > item.start)) ? get_text_from_seconds( item.end - item.start, true, true ) : this.summarizeTimingRange(item);
				nice_desc = '<i class="mdi mdi-circle">&nbsp;</i><b>Blackout:</b> ' + this.summarizeTimingRange(item);
			break;
			
			case 'delay':
				nice_icon = '<i class="mdi mdi-cog-outline"></i>';
				nice_type = 'Modifier';
				alt_type = 'Delay';
				short_desc = get_text_from_seconds(item.duration || 0, false, true);
				nice_desc = '<i class="mdi mdi-chat-sleep-outline">&nbsp;</i><b>Delay:</b> ' + short_desc;
			break;
			
			case 'precision':
				nice_icon = '<i class="mdi mdi-cog-outline"></i>';
				nice_type = 'Precision';
				alt_type = 'Precision';
				short_desc = 'On the minute';
				if (item.seconds && item.seconds.length) short_desc = item.seconds.map( sec => ':' + zeroPad(sec, 2) ).join(', ');
				nice_desc = '<i class="mdi mdi-progress-clock">&nbsp;</i><b>Seconds:</b> ' + short_desc;
			break;
			
			case 'quiet':
				nice_icon = '<i class="mdi mdi-cog-outline"></i>';
				nice_type = 'Modifier';
				alt_type = 'Quiet';
				short_desc = '';
				nice_desc = '';
				if (item.invisible) {
					short_desc += 'Invisible';
					nice_desc += '<i class="mdi mdi-selection-ellipse">&nbsp;</i><b>Invisible</b>';
				}
				if (item.ephemeral) {
					if (short_desc) short_desc += ', ';
					if (nice_desc) nice_desc += ', ';
					short_desc += 'Ephemeral';
					nice_desc += '<i class="mdi mdi-trash-can-outline">&nbsp;</i><b>Ephemeral</b>';
				}
				if (!short_desc) short_desc = '(None)';
				if (!nice_desc) nice_desc = '(None)';
			break;
			
			case 'plugin':
				nice_icon = '<i class="mdi mdi-power-plug"></i>';
				nice_type = alt_type = 'Plugin';
				nice_desc = this.getNicePlugin(item.plugin_id);
				var plugin = find_object( app.plugins, { id: item.plugin_id } ) || { title: item.plugin_id };
				short_desc = plugin.title;
				alt_icon = plugin.icon || menu_item.icon;
			break;
		} // switch item.type
		
		return { nice_icon, nice_type, alt_type, nice_desc, alt_icon, short_desc };
	}
	
	summarizeTimingRange(trigger) {
		// summarize date/time range, or single start/end
		var text = '';
		var tz = trigger.timezone || app.config.tz;
		var opts = this.getDateOptions({
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit',
			timeZone: tz
		});
		var formatter = new Intl.DateTimeFormat(opts.locale, opts);
		
		if (trigger.start && trigger.end) {
			// full range
			text = formatter.formatRange( new Date(trigger.start * 1000), new Date(trigger.end * 1000) );
		}
		else if (trigger.start) {
			// start only
			text = "Start on " + formatter.format( new Date(trigger.start * 1000) );
		}
		else if (trigger.end) {
			// end only
			text = "End on " + formatter.format( new Date(trigger.end * 1000) );
		}
		else return "n/a";
		
		// show timezone if it differs from user's current
		var ropts = Intl.DateTimeFormat().resolvedOptions();
		var user_tz = app.user.timezone || ropts.timeZone;
		if (user_tz != tz) text += ' (' + tz + ')';
		
		return text;
	}
	
	// Run Event
	
	doRunEvent(event) {
		// show dialog to run event and collect user form fields, if applicable
		var self = this;
		var title = "Run Event";
		var btn = ['run-fast', 'Run Now'];
		var re_config = config.run_event_dialog || {};
		var html = '';
		app.clearError();
		
		if (typeof(event) == 'string') {
			event = find_object( app.events, { id: event } );
			if (!event) return app.doError("Event not found.");
		}
		
		var category = find_object( app.categories, { id: event.category } );
		if (!category) return app.doError("Cannot run event: Category not found: " + event.category);
		
		// create temp combo limits array, with full inheritance
		var limits = [];
		if (event.limits && event.limits.length) limits = limits.concat( event.limits );
		if (category.limits && category.limits.length) limits = limits.concat( category.limits.filter( limit => limit.enabled ) );
		
		var temp_job_type = (event.type == 'workflow') ? 'workflow' : 'default';
		if (config.job_universal_limits && config.job_universal_limits[temp_job_type]) {
			limits = limits.concat( config.job_universal_limits[temp_job_type].filter( limit => limit.enabled && limit.type ) );
		}
		
		// event may disallow files
		var ok_show_files = true;
		var limit = find_object( limits, { type: 'file', enabled: true } );
		if (limit && (limit.amount == 0)) ok_show_files = false;
		if (re_config.hide_files) ok_show_files = false;
		
		// event may disallow tags
		var ok_show_tags = true;
		var tag_limit = find_object( limits, { type: 'tag', enabled: true } );
		if (tag_limit && (tag_limit.amount == 0)) ok_show_tags = false;
		if (re_config.hide_tags) ok_show_tags = false;
		
		// queue priority
		var queue_limit = find_object( limits, { type: 'queue', enabled: true } );
		var ok_show_priority = !!(queue_limit && queue_limit.amount);
		if (re_config.hide_priority) ok_show_priority = false;
		
		// show or hide params as needed
		var ok_show_params = !!(event.fields && event.fields.length);
		if (re_config.hide_params) ok_show_params = false;
		
		if (ok_show_params || ok_show_files || ok_show_tags || ok_show_priority) {
			// complex dialog with form fields
			html += `<div class="dialog_intro">You are about to manually launch a job for the event &ldquo;<b>${event.title}</b>&rdquo;.`;
			if (ok_show_params) html += `  Please enter values for all the event-defined parameters below.`;
			html += `</div>`;
			html += '<div class="dialog_box_content scroll maximize">';
			
			if (ok_show_files) {
				// user files
				var cap_suffix = '';
				if (limit) {
					var limit_args = this.getResLimitDisplayArgs(limit);
					cap_suffix += "  " + limit_args.nice_desc + " allowed.";
				}
				
				html += this.getFormRow({
					label: 'User Files:',
					content: this.getDialogFileUploader(limit),
					caption: 'Optionally upload and attach files to the job.' + cap_suffix
				});
			}
			
			if (ok_show_tags) {
				// tags
				html += this.getFormRow({
					id: 'd_re_tags',
					content: this.getFormMenuMulti({
						id: 'fe_re_tags',
						options: app.tags,
						values: [],
						default_icon: 'tag-outline',
						// 'data-shrinkwrap': 1
					})
				});
			}
			
			if (ok_show_priority) {
				html += this.getFormRow({
					label: 'Queue Hint:',
					content: this.getFormCheckbox({
						id: 'fe_re_priority',
						label: 'High Priority',
						checked: false
					}),
					caption: 'Optionally prioritize job so it jumps to the front of the queue (if applicable).'
				});
			}
			
			// user form fields
			if (ok_show_params) {
				html += this.getFormRow({
					label: 'User Parameters:',
					content: '<div class="plugin_param_editor_cont">' + this.getParamEditor(event.fields, {}) + '</div>',
					// caption: 'Enter values for all the event-defined parameters here.'
				});
			}
			
			html += '</div>';
		}
		else {
			// simple confirmation dialog
			html += `Are you sure you want to manually launch a job for the event &ldquo;<b>${event.title}</b>&rdquo;?`;
		}
		
		Dialog.confirm( title, html, btn, function(result) {
			if (!result) return;
			app.clearError();
			
			var job = deep_copy_object(event);
			if (!job.params) job.params = {};
			
			if (ok_show_params) {
				var fields = self.getParamValues(event.fields || []);
				if (!fields) return; // validation error
				merge_hash_into( job.params, fields );
			}
			
			// add tags if specified
			if (ok_show_tags) {
				var tags = $('#fe_re_tags').val();
				if (tags.length) {
					job.tags = tags;
					if (tag_limit && (tags.length > tag_limit.amount)) {
						return app.badField('#fe_re_tags', "The selected tags exceed the event limit of " + commify(tag_limit.amount) + ".");
					}
				}
			}
			
			// add files if user uploaded
			if (self.dialogFiles && self.dialogFiles.length) {
				if (!job.input) job.input = {};
				job.input.files = self.dialogFiles;
				delete self.dialogFiles; // destructive
			}
			
			// add priority if checked
			if (ok_show_priority && $('#fe_re_priority').is(':checked')) job.priority = true;
			
			Dialog.showProgress( 1.0, "Launching Job..." );
			
			app.api.post( 'app/run_event', job, function(resp) {
				Dialog.hideProgress();
				if (!self.active) return; // sanity
				
				// jump immediately to live job details page
				Nav.go('Job?id=' + resp.id);
			} ); // api.post
		}); // Dialog.confirm
		
		Dialog.onDragDrop = function(files) {
			// files dropped on dialog
			ZeroUpload.upload( files, {}, app.csrf_token ? { csrf_token: app.csrf_token } : {} );
		};
		
		Dialog.onHide = function() {
			// cleanup
			// FUTURE: If self.dialogFiles still exists here, delete in background (user canceled job)
			delete self.dialogFiles;
		};
		
		MultiSelect.init( $('#fe_re_tags') );
		Dialog.autoResize();
	}
	
	getDialogFileUploader(limit) {
		// setup file upload subsystem for jobs (for use in dialog)
		var self = this;
		var html = '';
		var settings = config.job_upload_settings;
		var btn = '<div class="button small" onClick="$P().uploadDialogFiles()"><i class="mdi mdi-cloud-upload-outline">&nbsp;</i>Upload Files...</div>';
		
		this.dialogFiles = [];
		
		if (!limit) limit = { amount: 0, size: 0, accept: "" };
		
		var max_files = 0;
		if (limit.amount) max_files = Math.min(limit.amount, settings.max_files_per_job);
		else max_files = settings.max_files_per_job;
		
		var max_size = 0;
		if (limit.size) max_size = Math.min(limit.size, settings.max_file_size);
		else max_size = settings.max_file_size;
		
		ZeroUpload.setURL( '/api/app/upload_job_input_files' );
		ZeroUpload.setMaxFiles( max_files );
		ZeroUpload.setMaxBytes( max_size );
		ZeroUpload.setFileTypes( limit.accept || settings.accepted_file_types );
		
		ZeroUpload.on('start', function() {
			$('#d_dialog_uploader').html( self.getNiceProgressBar(0, 'wider', true) );
		} );
		
		ZeroUpload.on('progress', function(progress) {
			self.updateProgressBar( progress.amount, $('#d_dialog_uploader .progress_bar_container') );
		} );
		
		ZeroUpload.on('complete', function(response, userData) {
			var data = null;
			try { data = JSON.parse( response.data ); }
			catch (err) {
				$('#d_dialog_uploader').html( btn );
				return app.doError("Upload Failed: JSON Parse Error: " + err);
			}
			
			if (data && (data.code != 0)) {
				$('#d_dialog_uploader').html( btn );
				return app.doError("Upload Failed: " + data.description);
			}
			
			// update local copy
			self.dialogFiles = self.dialogFiles.concat( data.files );
			
			var num_files = self.dialogFiles.length;
			var total_size = 0;
			
			self.dialogFiles.forEach( function(file) { total_size += file.size; } );
			
			$('#d_dialog_uploader').html(
				'<div class="button small loaded absorb" onClick="$P().uploadDialogFiles()">' + 
					'<i class="mdi mdi-check-circle-outline">&nbsp;</i>' + commify(num_files) + ' ' + pluralize('file', num_files) + ' uploaded (' + get_text_from_bytes(total_size) + ')' + 
				'</div>'
			);
		} );
		
		ZeroUpload.on('error', function(type, message, userData) {
			$('#d_dialog_uploader').html( btn );
			return app.doError("Upload Failed: " + message);
		} );
		
		ZeroUpload.init();
		
		html += '<div id="d_dialog_uploader">';
			html += btn;
		html += '</div>';
		
		return html;
	}
	
	uploadDialogFiles() {
		// upload files using ZeroUpload (for progress, etc.)
		ZeroUpload.chooseFiles( {}, app.csrf_token ? { csrf_token: app.csrf_token } : {} );
	}
	
	addPageDescription(page_id) {
		// if enabled, show a description of the current page
		var self = this;
		if (!page_id) page_id = this.ID;
		if (!app.user.page_info) return;
		if (this.div.find('#d_page_desc').length) return; // sanity
		
		var finish = function(resp) {
			var text = resp.text;
			if (!text.match( new RegExp("\\n##\\s+(" + page_id + ")\\s+([\\S\\s]+?)(\\n#|$)") )) return;
			var desc = RegExp.$2;
			
			var $box = $(`
				<div class="box" id="d_page_desc">
					<div class="box_title">
						<span style="color:var(--label-color)"><i class="mdi mdi-help-circle-outline">&nbsp;</i>What's Here?</span>
						<div class="button right mobile_collapse" onClick="$P().removePageDescriptions()"><i class="mdi mdi-close-circle-outline">&nbsp;</i><span>Hide</span></div>
					</div>
					<div class="box_content table">
						<div class="markdown-body desc-body">${marked.parse(desc, config.ui.marked_config)}</div>
					</div>
				</div>
			`);
			
			if (self.div.find('#d_page_desc').length) return; // sanity
			self.div.append($box);
			
			$box.buttonize();
			self.expandInlineImages( $box );
			self.highlightCodeBlocks( $box );
			self.fixDocumentLinks( $box );
			
			$box.find('div.markdown-body').find('a[href]').each( function() {
				var $this = $(this);
				if ($this.attr('href').match(/^\#Docs/)) {
					$this.prepend(`<i style="padding-right:2px" class="mdi mdi-file-document-outline"></i>`);
				}
			});
		}; // finish
		
		if (app._page_desc_cache) return finish(app._page_desc_cache);
		
		app.api.get( 'app/get_doc', { doc: 'pages' }, function(resp) {
			app._page_desc_cache = resp;
			finish(resp);
		} );
	}
	
	removePageDescriptions() {
		// hide current page description and disable setting in user prefs
		this.div.find('#d_page_desc').remove();
		
		app.api.post( 'app/user_settings', { page_info: false }, function(resp) {
			app.user = resp.user;
			app.applyUserRoles();
		});
	}
	
	get_plugin_deps_markdown(deps) {
		// render plugin dep summary into markdown
		var self = this;
		var md = '';
		
		if (deps.events.length) {
			// md += `\n#### Events:\n\n`;
			deps.events.forEach( function(id) {
				md += '- **' + self.getNiceEvent(id, true) + "**\n";
			} );
			// md += "\n";
		}
		if (deps.categories.length) {
			// md += `\n#### Categories:\n\n`;
			deps.categories.forEach( function(id) {
				md += '- **' + self.getNiceCategory(id, true) + "**\n";
			} );
			// md += "\n";
		}
		if (deps.groups.length) {
			// md += `\n#### Groups:\n\n`;
			deps.groups.forEach( function(id) {
				md += '- **' + self.getNiceGroup(id, true) + "**\n";
			} );
			// md += "\n";
		}
		if (deps.alerts.length) {
			// md += `\n#### Alerts:\n\n`;
			deps.alerts.forEach( function(id) {
				md += '- **' + self.getNiceAlert(id, true) + "**\n";
			} );
			// md += "\n";
		}
		
		return md;
	}
	
	get_plugin_dependants(plugin) {
		// get lists of things that depend on the current plugin
		var self = this;
		var events = {};
		var cats = {};
		var groups = {};
		var alerts = {};
		
		if (!plugin) plugin = this.plugin;
		if (!plugin.type.match(/^(action|event|scheduler)$/)) return false;
		
		app.events.forEach( function(event) {
			if ((plugin.type == 'event') && (event.plugin == plugin.id)) {
				events[ event.id ] = 1;
				return;
			}
			
			if (plugin.type == 'scheduler') {
				(event.triggers || []).forEach( function(trigger) {
					if ((trigger.type == 'plugin') && (trigger.plugin_id == plugin.id)) {
						events[ event.id ] = 1;
					}
				} );
			}
			
			if (plugin.type == 'action') {
				(event.actions || []).forEach( function(action) {
					if ((action.type == 'plugin') && (action.plugin_id == plugin.id)) {
						events[ event.id ] = 1;
					}
				} );
			}
			
			if (event.workflow && event.workflow.nodes) event.workflow.nodes.forEach( function(node) {
				if ((node.type == 'job') && node.data && node.data.plugin && (node.data.plugin == plugin.id)) events[ event.id ] = 1;
				if ((node.type == 'action') && node.data && node.data.plugin_id && (node.data.plugin_id == plugin.id)) events[ event.id ] = 1;
			} );
		} ); // foreach event
		
		app.alerts.forEach( function(alert) {
			if (find_object(alert.actions || [], { type: 'plugin', plugin_id: plugin.id })) alerts[ alert.id ] = 1;
		} );
		
		// categories
		if (plugin.type == 'action') {
			app.categories.forEach( function(cat) {
				(cat.actions || []).forEach( function(action) {
					if ((action.type == 'plugin') && (action.plugin_id == plugin.id)) cats[ cat.id ] = 1;
				} );
			} );
		}
		
		// groups
		if (plugin.type == 'action') {
			app.groups.forEach( function(group) {
				(group.alert_actions || []).forEach( function(action) {
					if ((action.type == 'plugin') && (action.plugin_id == plugin.id)) groups[ group.id ] = 1;
				} );
			} );
		}
		
		var info = {
			events: Object.keys(events),
			categories: Object.keys(cats),
			groups: Object.keys(groups),
			alerts: Object.keys(alerts)
		};
		
		if (!info.events.length && !info.categories.length && !info.groups.length && !info.alerts.length) return false;
		else return info;
	}
	
	show_bulk_search_export_dialog(title, sopts) {
		// show dialog for bulk search export
		var index = sopts.index;
		var html = '';
		html += `<div class="dialog_intro">This allows you to bulk export search results to your local machine.  Please select which table columns to include, and which file format you would prefer.</div>`;
		html += '<div class="dialog_box_content maximize scroll">';
		
		html += this.getFormRow({
			label: 'Table Columns:',
			content: this.getFormMenuMulti({
				id: 'fe_se_ex_cols',
				title: 'Select Columns',
				placeholder: '(None)',
				options: config.ui.db_export_columns[index],
				values: app.getPref(`bse.${index}.cols`) || config.ui.db_export_columns[index].map( function(item) { return item.id; } ),
				default_icon: 'database-marker-outline',
				'data-hold': 1,
				'data-shrinkwrap': 1,
				'data-select-all': 1
				// 'data-compact': 1
			}),
			caption: "Choose which table columns to include in your data export."
		});
		
		html += this.getFormRow({
			label: 'File Format:',
			content: this.getFormMenuSingle({
				id: 'fe_se_ex_fmt',
				title: 'Select Format',
				options: [ 
					{ id: 'csv', title: "CSV (Comma-Separated Values)", icon: 'file-delimited-outline' },
					{ id: 'tsv', title: "TSV (Tab-Separated Values)", icon: 'file-table-outline' },
					{ id: 'ndjson', title: "NDJSON (Newline-Delimited JSON)", icon: 'code-json' } 
				],
				value: app.getPref(`bse.${index}.fmt`) || 'csv',
				'data-shrinkwrap': 1,
			}),
			caption: "Choose which file format to generate for your data export."
		});
		
		// compress
		html += this.getFormRow({
			label: 'Compress:',
			content: this.getFormCheckbox({
				id: 'fe_se_ex_comp',
				label: 'Use Gzip Compression',
				checked: app.getPref(`bse.${index}.comp`) || false
			}),
			caption: 'Optionally compress the exported data with Gzip.'
		});
		
		html += '</div>';
		Dialog.confirm( title, html, ['database-export', "Export Now"], function(result) {
			if (!result) return;
			app.clearError();
			
			// prepare request
			var columns = $('#fe_se_ex_cols').val();
			var format = $('#fe_se_ex_fmt').val();
			var compress = $('#fe_se_ex_comp').is(':checked');
			
			if (!columns.length) {
				return app.badField('#fe_se_ex_cols', "Please select at least one table column to export.");
			}
			
			app.setPref(`bse.${index}.cols`, columns);
			app.setPref(`bse.${index}.fmt`, format);
			app.setPref(`bse.${index}.comp`, compress);
			
			sopts.columns = columns.join(',');
			sopts.format = format;
			if (compress) sopts.compress = 1;
			
			Dialog.hide();
			window.location = app.base_api_url + '/app/bulk_search_export' + compose_query_string(sopts);
		});
		
		MultiSelect.init( $('#fe_se_ex_cols') );
		SingleSelect.init( $('#fe_se_ex_fmt') );
		Dialog.autoResize();
	}
	
	compLoc(sock_loc, crit_loc) {
		// compare location and query string using criteria object
		if (sock_loc.id != crit_loc.id) return false;
		
		var num_crit = num_keys(crit_loc.query);
		var num_matched = 0;
		
		for (var key in crit_loc.query) {
			if (sock_loc.query[key] == crit_loc.query[key]) num_matched++;
		}
		
		return (num_matched == num_crit);
	}
	
	checkUserSyncWarning(thing) {
		// show warning if object is under remote sync governance
		if (!this.args || !this.args.id) return;
		var type = thing.replace(/\W+/g, '_').toLowerCase();
		var state_key = type + '-' + this.args.id;
		if (!app.state || !app.state.sync || !app.state.sync[state_key]) return;
		
		app.showMessage('warning', `This ${thing} is under remote management, and should not be edited here.`, 0);
	}
	
	checkUserEditWarning(thing) {
		// see if any other users are on the same page and sub-page, and display a warning
		var self = this;
		this.checkUserSyncWarning(thing);
		if (!app.socketNav) return; // sanity
		
		var loc = {
			id: this.ID,
			loc: Nav.currentAnchor,
			query: this.args
		};
		var users = {};
		
		Object.values(app.socketNav).forEach( function(socket) {
			if ((socket.username != app.username) && self.compLoc(socket.loc, loc)) users[ socket.username ] = 1;
		} );
		
		var user_list = Object.keys(users);
		var name_list = user_list.map( username => {
			var user = find_object( app.users, { username } );
			return user ? user.full_name : username;
		} );
		
		if (user_list.length) {
			var msg = '';
			if (user_list.length > 1) msg = `Multiple users are currently editing this ${thing}: ` + name_list.join(', ');
			else msg = name_list[0] + ` is currently editing this ${thing}`;
			msg += `.  Please proceed with caution, as your edits may collide.`;
			app.showMessage('warning', msg, 0);
		}
	}
	
	getActivityDisplayArgs(id) {
		// get display args for activity given id (i.e. 'event_delete')
		var args = { id: id, title: config.ui.activity_titles[id] || id };
		
		Object.keys(config.ui.activity_types).forEach( key => {
			var re = new RegExp(key);
			if (id.match(re)) {
				merge_hash_into( args, config.ui.activity_types[key] );
				return true;
			}
			return false;
		} );
		
		return args;
	}
	
	killCurrentProcess(elem) {
		// popup menu to select signal to send to process, via targeted temp job in new window
		// with auto-self-deleting ephemeral event and the built-in shellplug
		var self = this;
		var $elem = $(elem);
		var pid = $elem.data('pid');
		var server_id = $elem.data('server') || this.server.id;
		var server = app.servers[server_id];
		var cat_def = find_object( app.categories, { id: 'general' } ) || app.categories[0];
		
		if (!server) return app.doError("Server not found in active list: " + server_id);
		if (!String(pid).match(/^\d+$/)) return app.doError("Malformed PID: " + pid); // sanity
		if (!cat_def) return app.doError("No categories found.  Please add a category before killing processes.");
		if (!find_object(app.plugins, { id: 'shellplug' })) return app.doError("The built-in Shell Plugin was not found.");
		
		SingleSelect.popupQuickMenu({
			elem: elem,
			title: '<span style="color:var(--red)">Kill Process</span>',
			items: [
				{ "id": "TERM", "title": "Graceful Stop (SIGTERM)", "icon": "stop-circle-outline" },
				{ "id": "INT",  "title": "Interrupt (SIGINT)",      "icon": "hand-back-right-outline" },
				{ "id": "HUP",  "title": "Reload Config (SIGHUP)",  "icon": "reload" },
				{ "id": "USR1", "title": "User Signal 1 (SIGUSR1)", "icon": "flask-outline" },
				{ "id": "USR2", "title": "User Signal 2 (SIGUSR2)", "icon": "flask" },
				{ "id": "KILL", "title": "Force Kill (SIGKILL)",    "icon": "skull" }
			],
			value: '',
			nocheck: true,
			
			callback: function(sig) {
				if (!sig) return;
				
				var script = '';
				if (server.info.platform == 'win32') {
					script = `#!powershell\nWrite-Output "Killing process ${pid} with ${sig}..."\nStop-Process -Id ${pid}`;
					if (sig == 'KILL') script += ` -Force`;
					script += `\nWrite-Output "Done."\n`;
				}
				else {
					script = `#!/bin/sh\nset -e\necho "Killing process ${pid} with ${sig}..."\nkill -${sig} ${pid}\necho "Done."\n`;
				}
				
				var event = {
					enabled: true,
					title: "Kill Process",
					icon: 'target',
					category: cat_def.id,
					targets: [ server_id ],
					algo: 'random',
					plugin: 'shellplug',
					params: {
						script: script
					},
					triggers: [
						{ type: "manual", enabled: true }
					],
					actions: [
						{ type: "delete", enabled: true, condition: "complete" }
					],
					limits: [],
					fields: [],
					tags: [],
					notes: ""
				};
				
				var job = deep_copy_object(event);
				job.label = "Kill Process";
				
				// pre-open new window/tab for job details
				var win = window.open('', '_blank');
				
				app.api.post( 'app/create_event', event, function(resp) {
					// now run the job
					if (!self.active) return; // sanity
					job.id = resp.event.id;
					
					app.api.post( 'app/run_event', job, function(resp) {
						// Dialog.hideProgress();
						if (!self.active) return; // sanity
						
						// jump immediately to live details page in new window
						win.location.href = '#Job?id=' + resp.id;
					}, 
					function(err) {
						// capture error so we can close the window we just opened
						win.close();
						app.doError("API Error: " + err.description);
					}); // run_event error
				},
				function(err) {
					win.close();
					app.doError("API Error: " + err.description);
				} ); // create_event error
			} // callback
		}); // popupQuickMenu
	}
	
	configureExtension(elem) {
		// show dialog with extension's JSON configuration, save to main config overrides
		var self = this;
		var ext_id = $(elem).data('id');
		var ext = find_object( app.extensions, { id: ext_id } );
		var ext_base_config = null;
		
		var meta = find_object( app.marketRows || [], { id: ext.marketplace.id } );
		if (!meta) meta = { title: ext.marketplace.id };
		
		var finish = function(new_value) {
			// save changes
			if (!ext_base_config) return; // race condition
			
			ext_base_config[ ext.id ] = JSON.parse(new_value); // pre-validated, guaranteed to parse
			
			Dialog.showProgress( 1.0, "Saving Configuration..." );
			
			app.api.post( 'app/admin_update_config', { extensions: ext_base_config }, function(resp) {
				app.cacheBust = hires_time_now();
				Dialog.hideProgress();
				app.showMessage('success', "Your changes were saved successfully.");
			});
		}; // finish
		
		app.api.get( 'app/admin_get_config', {}, function(resp) {
			var { config, overrides, sample, markdown } = resp;
			if (!self.active) return; // sanity
			
			// save base config for saving
			ext_base_config = overrides.extensions || config.extensions || sample.extensions || {};
			
			// config may be in overrides, config, or sample
			// if none, allow client-side ext code to initialize it
			var ext_config = ext_base_config[ ext.id ] || null;
			if (!ext_config && ext.obj && ext.obj.initNewConfig) ext_config = ext.obj.initNewConfig();
			if (!ext_config) ext_config = {};
			
			self.editCodeAuto({
				title: `${meta.title} Configuration`, 
				code: JSON.stringify(ext_config, null, "\t"),
				format: 'json',
				button: ['floppy', 'Save Changes'],
				callback: finish
			});
		} );
	}
	
};
