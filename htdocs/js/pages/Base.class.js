// Base class for our pages to inherit from

// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

Page.Base = class Base extends Page {
	
	loading() {
		// show loading indicator
		this.div.html('<div class="loading_container"><div class="loading"></div></div>');
	}
	
	getNiceAPIKey(item, link) {
		// overriding method in xyops-theme page.js
		if (item && (typeof(item) == 'string')) item = find_object( app.api_keys, { id: item } );
		if (!item) return config.ui.labels.not_available;
		
		var key = item.api_key || item.key;
		var title = item.title;
		
		// this is the override here:
		if ((link === true) && !item.id) link = false;
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(title) + '">';
		var icon = '<i class="mdi mdi-' + (item.icon || 'key') + '"></i>';
		if (link) {
			if (link === true) link = '#APIKeys?sub=edit&id=' + item.id;
			html += '<a href="' + link + '">';
			html += icon + '<span>' + title + '</span></a>';
		}
		else {
			html += icon + title;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceMaster(item) {
		// get formatted master with icon, plus optional link
		if (!item) return config.ui.labels.none_parens;
		if (typeof(item) == 'string') item = { id: item };
		
		var html = '<span class="nowrap" data-private>';
		var icon = '<i class="mdi mdi-database"></i>';
		html += icon + app.formatHostname(item.id);
		html += '</span>';
		
		return html;
	}
	
	getNiceGroupList(groups, none, icon_override) {
		// get formatted group list
		var self = this;
		if (typeof(groups) == 'string') groups = groups.split(/\,\s*/);
		
		if (app.isUserLimited()) {
			// prune groups user doesn't have access to
			groups = groups.filter( group => {
				if ((typeof(group) == 'string') && !find_object(app.groups, { id: group })) return false;
				return true;
			} );
		}
		
		if (!groups || !groups.length) return none || config.ui.labels.none_parens;
		return groups.map( function(group) { return self.getNiceGroup(group, false, icon_override); } ).join(', ');
	}
	
	getNiceGroup(item, link, icon_override) {
		// get formatted group with icon, plus optional link
		if (typeof(item) == 'string') {
			var group = find_object(app.groups, { id: item });
			if (group) item = group;
			else {
				item = { id: item, title: item };
				link = false;
			}
		}
		if (!item) return config.ui.labels.none_parens;
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(item.title) + '">';
		var icon = '<i class="mdi mdi-' + (icon_override || item.icon || 'server-network') + '"></i>';
		if (link) {
			if (link === true) link = '#Groups?sub=view&id=' + item.id;
			html += '<a href="' + link + '">';
			html += icon + '<span>' + item.title + '</span></a>';
		}
		else {
			html += icon + item.title;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceCategory(item, link) {
		// get formatted category with icon, plus optional link
		if (typeof(item) == 'string') item = find_object(app.categories, { id: item });
		if (!item) return config.ui.labels.none_parens;
		
		// if user cannot edit categories, no linky!
		if (!app.hasPrivilege('edit_categories')) link = false;
		
		var cat_class = '';
		if (item.color) cat_class = 'cat_' + item.color;
		
		var html = '<span class="nowrap ' + cat_class + '" title="' + encode_attrib_entities(item.title) + '">';
		var icon = '<i class="mdi mdi-' + (item.icon || 'folder-open-outline') + '"></i>';
		if (link) {
			if (link === true) link = '#Categories?sub=edit&id=' + item.id;
			html += '<a href="' + link + '" class="' + cat_class + '">';
			html += icon + '<span>' + item.title + '</span></a>';
		}
		else {
			html += icon + item.title;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceCategoryList(cats, link, glue) {
		// get formatted cat list
		var self = this;
		if (!glue) glue = ', ';
		if (!cats || !cats.length) return config.ui.labels.none_parens;
		if (typeof(cats) == 'string') cats = cats.split(/\,\s*/);
		return cats.map( function(cat) { return self.getNiceCategory(cat, link); } ).join(glue);
	}
	
	getNiceMonitor(item, link) {
		// get formatted monitor with icon, plus optional link
		if (typeof(item) == 'string') item = find_object(app.monitors, { id: item });
		if (!item) return config.ui.labels.none_parens;
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(item.title) + '">';
		var icon = '<i class="mdi mdi-' + (item.icon || 'chart-line') + '"></i>';
		if (link) {
			html += '<a href="#Monitors?sub=edit&id=' + item.id + '">';
			html += icon + '<span>' + item.title + '</span></a>';
		}
		else {
			html += icon + item.title;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceAlert(item, link) {
		// get formatted alert with icon, plus optional link
		if (typeof(item) == 'string') item = find_object(app.alerts, { id: item });
		if (!item) return config.ui.labels.none_parens;
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(item.title) + '">';
		var icon = '<i class="mdi mdi-' + (item.icon ? item.icon : (item.enabled ? 'bell-outline' : 'bell-off-outline')) + '"></i>';
		if (link) {
			html += '<a href="#AlertSetup?sub=edit&id=' + item.id + '">';
			html += icon + '<span>' + item.title + '</span></a>';
		}
		else {
			html += icon + item.title;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceAlertElapsedTime(alert, abbrev, no_secondary) {
		// render nice elapsed time display
		var elapsed = Math.floor( Math.max( 0, alert.active ? (time_now() - alert.date) : (alert.modified - alert.date) ) );
		var icon = alert.active ? 'progress-clock' : 'clock-check-outline';
		return '<i class="mdi mdi-' + icon + '">&nbsp;</i>' + get_text_from_seconds( elapsed, abbrev, no_secondary );
	}
	
	getNiceAlertStatus(alert) {
		// render nice alert status
		return alert.active
			? `<span class="color_label red"><i class="mdi mdi-alert-circle">&nbsp;</i>${config.ui.labels.active}</span>`
			: `<span class="color_label gray"><i class="mdi mdi-check-circle">&nbsp;</i>${config.ui.labels.cleared}</span>`;
	}
	
	getNiceAlertID(item, link) {
		// get formatted alert id
		var html = '<span class="nowrap">';
		var icon = '<i class="mdi mdi-' + (item.active ? 'progress-alert' : 'alert-circle-outline') + '"></i>';
		if (link) {
			html += '<a href="#Alerts?sub=view&id=' + item.id + '">';
			html += icon + '<span>' + item.id + '</span></a>';
		}
		else {
			html += icon + item.id;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceSnapshotID(item, link) {
		// get formatted snap id
		var html = '<span class="nowrap">';
		var icon = '<i class="mdi mdi-' + ((item.type == 'group') ? 'monitor-multiple' : 'monitor-screenshot') + '"></i>';
		if (link) {
			html += '<a href="#Snapshots?sub=view&id=' + item.id + '">';
			html += icon + '<span>' + item.id + '</span></a>';
		}
		else {
			html += icon + item.id;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceSnapshotSource(item) {
		// get formatted snap source
		// sources: alert, user, watch, job
		if (item.source == 'user') return this.getNiceUser(item.username, true);
		var source = find_object(config.ui.menus.snapshot_source_menu, { id: item.source });
		var icon = source ? source.icon : 'palette-swatch-outline';
		var title = source ? source.title : ucfirst(item.source);
		
		return `<i class="mdi mdi-${icon}">&nbsp;</i>${title}`;
	}
	
	getNiceCopyableID(id, icon = 'clipboard-text-outline') {
		// show nice ID with copy-to-clipboard
		var html = '<span class="nowrap">';
		html += `<button class="link" onClick="$P().copyID(this)" title="${encode_attrib_entities(config.ui.tooltips.copy_id)}">`;
		html += '<i class="mdi mdi-' + icon + '"></i><span>' + id + '</span></button>';
		html += '</span>';
		return html;
	}
	
	copyID(elem) {
		// copy ID to clipboard, and update icon
		copyToClipboard( $(elem).find('span').text() );
		$(elem).find('i.mdi').removeClass().addClass([ 'mdi', 'mdi-clipboard-check-outline' ]);
		// $(elem).css('color', 'var(--green)');
		app.showMessage('info', 'id_copied');
	}
	
	copyFormID(elem) {
		// copy ID to clipboard from inside form, as suffix icon
		var $elem = $(elem);
		var $row = $elem.closest('.form_row');
		copyToClipboard( $row.find('.fr_content input').val() );
		$elem.removeClass().addClass([ 'form_suffix_icon', 'mdi', 'mdi-clipboard-check-outline' ]).css('color', 'var(--green)');
		app.showMessage('info', 'id_copied');
	}
	
	getNiceProcessText(item) {
		// get short process name from full path + args
		if (item.name) {
			// short name already provided (i.e. win32), but do some final massaging
			if ((item.name == 'svchost.exe') && item.command && item.command.match(/\s+\-s\s+(\S+)/)) return RegExp.$1;
			else return item.name;
		}
		
		var short_cmd = '' + item.command;
		short_cmd = short_cmd.replace(/\s[\-\(\/\*].*$/, '');
		
		if (short_cmd.match(/^\w\:\\/)) {
			// windows path
			short_cmd = short_cmd.replace(/\\$/, "").replace(/^(.*)\\([^\\]+)$/, "$2");
		}
		else if (short_cmd.match(/^\//)) {
			// unix path
			short_cmd = basename(short_cmd);
		}
		
		if ((short_cmd.length > 32) && short_cmd.match(/\s/)) {
			// longer commands get chopped at the first space
			short_cmd = short_cmd.replace(/\:?\s.*$/, '');
		}
		
		// colon space gets chopped
		short_cmd = short_cmd.replace(/\:\s+.*$/, '');
		
		return short_cmd;
	}
	
	getNiceProcess(item, link) {
		// get formatted process cmd
		var short_cmd = this.getNiceProcessText(item);
		
		var icon_name = 'console';
		if (item.job && app.activeJobs[item.job]) icon_name = 'timer-play-outline';
		else if (item.job) icon_name = 'timer-outline';
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(short_cmd) + '">';
		var icon = '<i class="mdi mdi-' + icon_name + '"></i>';
		if (link) {
			if (typeof(link) != 'string') {
				if (item.server) link = `$P().showGroupProcessInfo(${item.pid},'${item.server}')`;
				else link = '$P().showProcessInfo(' + item.pid + ')';
			}
			html += '<a class="link" onClick="' + link + '" title="' + encode_attrib_entities(item.command) + '">';
			html += icon + '<span>' + encode_entities(short_cmd) + '</span></a>';
		}
		else {
			html += icon + encode_entities(short_cmd);
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceMonitoringLabel(value, labels, key) {
		// Look up known IDs and keep unfamiliar values as reported.
		var text = String(value ?? '');
		key = key || text.toLowerCase() || 'unknown';
		if (Object.hasOwn(labels, key)) return labels[key];
		return key === 'unknown' ? config.ui.labels.unknown : encode_entities(text);
	}
	
	getNiceConnectionState(state) {
		// Normalize connection state spellings used by different platforms.
		var key = String(state ?? '').toLowerCase().replace(/-/g, '_').replace(/^fin_wait([12])$/, 'fin_wait_$1');
		return this.getNiceMonitoringLabel(state, config.ui.labels.connection_states, key);
	}
	
	getNiceChannel(item, link) {
		// get formatted channel with icon, plus optional link
		if (typeof(item) == 'string') item = find_object(app.channels, { id: item });
		if (!item) return config.ui.labels.none_parens;
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(item.title) + '">';
		var icon = '<i class="mdi mdi-' + (item.icon || 'bullhorn-outline') + '"></i>';
		if (link) {
			html += '<a href="#Channels?sub=edit&id=' + item.id + '">';
			html += icon + '<span>' + item.title + '</span></a>';
		}
		else {
			html += icon + item.title;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceWebHook(item, link) {
		// get formatted web hook with icon, plus optional link
		if (typeof(item) == 'string') item = find_object(app.web_hooks, { id: item });
		if (!item) return config.ui.labels.none_parens;
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(item.title) + '">';
		var icon = '<i class="mdi mdi-' + (item.icon || 'webhook') + '"></i>';
		if (link) {
			html += '<a href="#WebHooks?sub=edit&id=' + item.id + '">';
			html += icon + '<span>' + item.title + '</span></a>';
		}
		else {
			html += icon + item.title;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceBucket(item, link) {
		// get formatted bucket with icon, plus optional link
		if (typeof(item) == 'string') item = find_object(app.buckets, { id: item });
		if (!item) return config.ui.labels.none_parens;
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(item.title) + '">';
		var icon = '<i class="mdi mdi-' + (item.icon || 'pail-outline') + '"></i>';
		if (link) {
			html += '<a href="#Buckets?sub=edit&id=' + item.id + '">';
			html += icon + '<span>' + item.title + '</span></a>';
		}
		else {
			html += icon + item.title;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceSecret(item, link) {
		// get formatted secret with icon, plus optional link
		if (typeof(item) == 'string') item = find_object(app.secrets, { id: item });
		if (!item) return config.ui.labels.none_parens;
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(item.title) + '">';
		var icon = '<i class="mdi mdi-' + (item.icon || 'shield-lock-outline') + '"></i>';
		if (link) {
			html += '<a href="#Secrets?sub=edit&id=' + item.id + '">';
			html += icon + '<span>' + item.title + '</span></a>';
		}
		else {
			html += icon + item.title;
		}
		
		html += '</span>';
		return html;
	}
	
	getNicePlugin(item, link) {
		// get formatted plugin with icon, plus optional link
		if (typeof(item) == 'string') item = find_object(app.plugins, { id: item });
		if (!item) return config.ui.labels.none_parens;
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(item.title) + '">';
		var icon = '<i class="mdi mdi-' + (item.icon || 'power-plug-outline') + '"></i>';
		if (link) {
			if (item.marketplace) html += '<a href="#Marketplace?id=' + encodeURIComponent(item.marketplace.id) + '">';
			else html += '<a href="#Plugins?sub=edit&id=' + item.id + '">';
			html += icon + '<span>' + item.title + '</span></a>';
		}
		else {
			html += icon + item.title;
		}
		
		html += '</span>';
		return html;
	}
	
	getNicePluginList(plugins, link, glue) {
		// get formatted plugin list
		var self = this;
		if (!glue) glue = ', ';
		if (!plugins || !plugins.length) return config.ui.labels.none_parens;
		if (typeof(plugins) == 'string') plugins = plugins.split(/\,\s*/);
		return plugins.map( function(plugin) { return self.getNicePlugin(plugin, link); } ).join(glue);
	}
	
	getNicePluginType(type) {
		// get formatted plugin type
		var option = find_object(config.ui.dom.fe_ep_type.options, { id: type });
		var icon = option ? option.icon : '';
		var title = option ? option.title : ' ' + config.ui.labels.plugin;
		
		var html = '<span class="nowrap">';
		html += '<i class="mdi mdi-' + icon + '"></i><span>' + title + '</span>';
		html += '</span>';
		return html;
	}
	
	getNiceEvent(item, link, opts = {}) {
		// get formatted event with icon, plus optional link
		if (typeof(item) == 'string') item = find_object(app.events, { id: item });
		if (!item) return config.ui.labels.none_parens;
		
		var default_icon = 'file-clock-outline';
		var loc = '#Events';
		
		// pick default icon based on event attributes
		if (item.type == 'workflow') {
			default_icon = 'clipboard-flow-outline';
			if (find_object(item.actions || [], { type: 'run_event', enabled: true })) default_icon = 'clipboard-arrow-right';
			if (!item.enabled) default_icon = 'clipboard-outline';
		}
		else {
			if (find_object(item.actions || [], { type: 'run_event', enabled: true })) default_icon = 'file-move';
			if (!item.enabled) default_icon = 'file-outline';
		}
		
		// locate category for color
		var cat_class = '';
		if (item.category) {
			var category = find_object( app.categories, { id: item.category } );
			if (category.color) cat_class = 'cat_' + category.color;
		}
		
		var title = opts.title || item.title;
		var tooltip = opts.title ? `${opts.title} (${item.title})` : item.title;
		var html = '<span class="nowrap ' + cat_class + '" title="' + encode_attrib_entities(tooltip) + '">';
		var icon = '<i class="mdi mdi-' + (opts.icon || item.icon || default_icon) + '"></i>';
		if (link) {
			html += '<a href="' + loc + '?id=' + item.id + '" class="' + cat_class + '">';
			html += icon + '<span>' + title + '</span></a>';
		}
		else {
			html += icon + title;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceEventList(events, link, glue) {
		// get formatted event list
		var self = this;
		if (!glue) glue = ', ';
		if (!events || !events.length) return config.ui.labels.none_parens;
		if (typeof(events) == 'string') events = events.split(/\,\s*/);
		return events.map( function(event) { return self.getNiceEvent(event, link); } ).join(glue);
	}
	
	getNiceWorkflowJob(workflow, link) {
		// get formatted workflow job ID with icon, plus optional link
		if (!workflow || !workflow.job) return config.ui.labels.none_parens;
		
		var html = '<span class="nowrap">';
		var icon = '<i class="mdi mdi-clipboard-play-outline"></i>';
		if (link) {
			html += '<a href="#Job?id=' + workflow.job + '">';
			html += icon + '<span>' + workflow.job + '</span></a>';
		}
		else {
			html += icon + id;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceWorkflowNodeType(node) {
		// get formatted workflow node type with suitable icon
		if (!node) return config.ui.labels.not_available;
		var info = find_object( config.ui.menus.workflow_node_types, { id: node.type } );
		if (!info) return '(' + node.type + ')';
		return '<i class="mdi mdi-' + info.icon +'">&nbsp;</i>' + info.title;
	}
	
	getNiceJobEvent(job, link) {
		// get nice event formatted as running job, supporting workflows etc.
		if (job.type == 'adhoc') {
			var plugin = find_object( app.plugins, { id: job.plugin } );
			if (!plugin) return config.ui.labels.not_available; // sanity
			
			var title = '';
			var icon_id = '';
			
			if ('plabel' in job) {
				// new
				title = job.plabel || plugin.title;
				icon_id = job.picon || plugin.icon || 'power-plug-outline';
			}
			else {
				// legacy
				title = job.label || plugin.title;
				icon_id = job.icon || plugin.icon || 'power-plug-outline';
			}
			
			var html = '<span class="nowrap">';
			var icon = '<i class="mdi mdi-' + icon_id + '"></i>';
			html += icon + strip_html(title);
			
			html += '</span>';
			return html;
		}
		else if ('plabel' in job) {
			// custom label for event (from workflow node)
			return this.getNiceEvent(job.event, link, {
				title: strip_html(job.plabel)
			});
		}
		else if (job.event_revision) {
			var event = find_object(app.events, { id: job.event });
			if (!event) return config.ui.labels.none_parens;
			
			// check for current revision, display normally
			if (event.revision == job.event_revision) return this.getNiceEvent(job.event, link);
			
			// show previous title and rev with different icons
			var icon = '<i class="mdi mdi-' + ((event.type == 'workflow') ? 'clipboard-outline' : 'file-outline') + '"></i>';
			var nice_title = substitute(config.ui.labels.event_title_with_revision, { title: String(job.event_title), revision: job.event_revision });
			
			var html = '<span class="nowrap" title="' + encode_attrib_entities(nice_title) + '">';
			html += '<a href="#Events?id=' + event.id + '&rev=' + job.event_revision + '">';
			html += icon + '<span>' + nice_title + '</span></a>';
			html += '</span>';
			
			return html;
		}
		else return this.getNiceEvent(job.event, link);
	}
	
	getNiceTicket(ticket, link) {
		// return formatted ticket subject
		if (link) return '<span class="nowrap"><a href="#' + ticket.num + '"><i class="mdi mdi-text-box-outline"></i><b>' + strip_html(ticket.subject) + '</b></a></span>';
		else return '<span class="nowrap"><i class="mdi mdi-text-box-outline"></i><b>' + strip_html(ticket.subject) + '</b></span>';
	}
	
	getNiceTicketStatus(status) {
		// get formatted ticket status with suitable icon
		if (!status) return config.ui.labels.not_available;
		var info = find_object( config.ui.menus.ticket_statuses, { id: status } );
		if (!info) return '(' + status + ')';
		return '<i class="mdi mdi-' + info.icon +'">&nbsp;</i>' + info.title;
	}
	
	getNiceTicketType(type) {
		// get formatted ticket type with suitable icon
		if (!type) return config.ui.labels.not_available;
		var info = find_object( config.ui.menus.ticket_types, { id: type } );
		if (!info) return '(' + type + ')';
		return '<i class="mdi mdi-' + info.icon +'">&nbsp;</i>' + info.title;
	}
	
	getNiceServer(item, link) {
		// get formatted server with icon, plus optional link
		if (!item) return config.ui.labels.none_parens;
		if (typeof(item) == 'string') {
			// assume id (fallback to hostname, then fallback to "offline" server)
			var orig_item = item;
			item = find_object(app.servers, { id: orig_item }) || find_object(app.servers, { hostname: orig_item });
			if (!item && this.servers) item = find_object(this.servers, { id: orig_item });
			if (!item && app.serverCache) {
				item = find_object(app.serverCache, { id: orig_item });
				if (item) item = { ...item, icon: 'close-network-outline' };
			}
			if (!item) {
				item = { id: orig_item, hostname: orig_item, icon: 'close-network-outline' };
			}
		}
		if (!item) return config.ui.labels.none_parens;
		
		var text = item.title || app.formatHostname(item.hostname);
		var sicon = this.getNiceServerIcon(item);
		var html = '<span class="nowrap" title="' + encode_attrib_entities(text) + '">';
		var icon = '<i class="mdi mdi-' + (item.offline ? 'close-network-outline' : (sicon || 'router-network')) + '"></i>';
		
		// Server titles and hostname fallbacks are plain text, never HTML.
		if (link) {
			html += '<a href="#Servers?id=' + item.id + '" data-server="' + item.id + '" onClick="return $P().clickServer(this,event)">' + icon + '<span data-private>' + encode_entities(text) + '</span></a>';
		}
		else {
			html += icon + '<span data-private>' + encode_entities(text) + '</span>';
		}
		
		html += '</span>';
		return html;
	}
	
	clickServer(elem, event) {
		// open terminal if alt-left-clicked
		if (event.button === 0 && event.altKey) {
			// Left-click + Alt/Option
			var server_id = $(elem).data('server');
			var server = find_object(app.servers, { id: server_id });
			if (!server) {
				app.doError('terminal_server_offline');
				return false;
			}
			if (!server.info?.features?.terminal) {
				app.doError('terminal_live_access_unsupported');
				return false;
			}
			window.open( app.base_api_url + '/app/term?server=' + server_id );
			return false; // Prevent navigation
		}
		
		return true; // Allow normal browser behavior
	}
	
	getNiceServerText(item) {
		// get server label or hostname in plain text (no HTML markup)
		if (!item) return config.ui.labels.none_parens;
		if (app.privacyMode()) return config.ui.labels.redacted_parens;
		
		if (typeof(item) == 'string') {
			// assume id (fallback to hostname, then fallback to "offline" server)
			var orig_item = item;
			item = find_object(app.servers, { id: orig_item }) || find_object(app.servers, { hostname: orig_item });
			if (!item && this.servers) item = find_object(this.servers, { id: orig_item });
			if (!item) {
				item = { id: orig_item, hostname: orig_item, icon: 'close-network-outline' };
			}
		}
		if (!item) return config.ui.labels.none_parens;
		
		return item.title || app.formatHostname(item.hostname);
	}
	
	getNiceTarget(target, link) {
		// get formatted target, which may be a group or a server
		if (find_object(app.groups, { id: target })) return this.getNiceGroup(target, link);
		if (find_object(app.servers, { id: target })) return this.getNiceServer(target, link);
		
		// if target looks like a server, still call getNiceServer, for offline icon
		if (target && (''+target).match(/^s/)) return this.getNiceServer(target, link);
		return target;
	}
	
	getNiceTargetList(targets, link, glue) {
		// get formatted target list
		var self = this;
		if (!glue) glue = ', ';
		if (!targets || !targets.length) return config.ui.labels.none_parens;
		if (typeof(targets) == 'string') targets = targets.split(/\,\s*/);
		return targets.map( function(target) { return self.getNiceTarget(target, link); } ).join(glue);
	}
	
	getNiceTagList(tags, link, glue) {
		// get formatted tag group
		var self = this;
		if (!glue) glue = ', ';
		if (typeof(tags) == 'string') tags = tags.split(/\,\s*/);
		if (!tags || !Array.isArray(tags)) return config.ui.labels.none_parens;
		tags = tags.filter( function(tag) { return !String(tag).match(/^_/); } ); // filter out system tags
		if (!tags.length) return config.ui.labels.none_parens;
		return tags.map( function(tag) { return self.getNiceTag(tag, link); } ).join(glue);
	}
	
	getNiceTagListText(tags) {
		// just the text, ma'am
		if (!tags || !Array.isArray(tags)) return config.ui.labels.none_parens;
		return (tags || []).map( function(tag) {
			var tag_def = find_object( app.tags, { id: tag } );
			return tag_def ? tag_def.title : `(${tag})`;
		} ).join(', ') || config.ui.labels.none_parens;
	}
	
	getNiceTag(tag, link) {
		// get formatted tag with icon, plus optional link
		if (!tag) return config.ui.labels.none_parens;
		if (typeof(tag) == 'string') {
			var tag_def = find_object( app.tags, { id: tag } );
			if (tag_def) tag = tag_def;
			else {
				// deleted tag, no link
				tag = { id: tag, title: tag };
				link = false;
			}
		}
		else if (!isa_hash(tag)) return config.ui.labels.none_parens;
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(tag.title) + '">';
		var icon = '<i class="mdi mdi-' + (tag.icon || 'tag-outline') + '"></i>';
		
		if (link) {
			if (link === true) {
				link = '#Tags?sub=edit&id=' + tag.id;
			}
			html += '<a href="' + link + '">';
			html += icon + '<span>' + tag.title + '</span></a>';
		}
		else {
			html += icon + tag.title;
		}
		html += '</span>';
		
		return html;
	}
	
	getNiceAlgo(id) {
		// get nice event target algorithm
		if (!id) return config.ui.labels.none_parens;
		var default_icon = 'arrow-decision';
		var algo = find_object( config.ui.menus.event_target_algo_menu, { id: id } );
		if (!algo && id.match(/^monitor\:(\w+)$/)) {
			var mon_id = RegExp.$1;
			var mon_def = find_object( app.monitors, { id: mon_id } );
			if (mon_def) algo = mon_def;
		}
		if (!algo) return config.ui.labels.not_available;
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(algo.title) + '">';
		var icon = '<i class="mdi mdi-' + (algo.icon || default_icon) + '"></i>';
		html += icon + algo.title;
		html += '</span>';
		
		return html;
	}
	
	getNiceRole(role, link) {
		// get formatted role with icon, plus optional link
		if (!role) return config.ui.labels.none_parens;
		if (typeof(role) == 'string') {
			var role_def = find_object( app.roles, { id: role } );
			if (role_def) role = role_def;
			else {
				// deleted role, no link
				role = { id: role, title: role };
				link = false;
			}
		}
		
		var html = '<span class="nowrap" title="' + encode_attrib_entities(role.title) + '">';
		var icon = '<i class="mdi mdi-' + (role.icon || 'account-group-outline') + '"></i>';
		
		if (link) {
			if (link === true) {
				link = '#Roles?sub=edit&id=' + role.id;
			}
			html += '<a href="' + link + '">';
			html += icon + '<span>' + role.title + '</span></a>';
		}
		else {
			html += icon + role.title;
		}
		html += '</span>';
		
		return html;
	}
	
	getNiceFile(filename, link, icon) {
		// get nice file with type-appropriate icon
		if (!icon) icon = 'file-outline';
		var html = '';
		var ext = '';
		if (filename.match(/\.(\w+)$/)) ext = RegExp.$1.toLowerCase();
		
		if (ext.match(/^(jpg|jpe|jpeg|gif|bmp|png|webp|svg|avif|heic|heif|tif|tiff|ico)$/)) icon = 'file-image-outline';
		else if (ext.match(/^(mp4|m4v|mkv|mov|avi|webm|mpg|mpeg|wmv)$/)) icon = 'file-video-outline';
		else if (ext.match(/^(mp3|m4a|ogg|wav|flac|aac|opus)$/)) icon = 'file-music-outline';
		else if (ext.match(/^(txt|log|md|rtf)$/)) icon = 'file-document-outline';
		else if (ext.match(/^(xml|dtd|json|jsonl|ndjson|yml|yaml|toml|ini|conf|cfg|cnf|env|sql|js|mjs|cjs|jsx|ts|tsx|py|pl|rb|go|rs|php|html|htm|css|c|h|cpp|hpp|sh|bash|zsh|ps1|bat|cmd)$/)) icon = 'file-code-outline';
		else if (ext.match(/^(csv|tsv)$/)) icon = 'file-delimited-outline';
		else if (ext.match(/^(xls|xlsx|xlsm|ods)$/)) icon = 'file-table-outline';
		else if (ext.match(/^(doc|docx|odt)$/)) icon = 'file-word-outline';
		else if (ext.match(/^(ppt|pptx|odp)$/)) icon = 'file-powerpoint-outline';
		else if (ext.match(/^(pdf)$/)) icon = 'file-sign';
		else if (ext.match(/^(zip|tar|gz|xz|7z|rar|tgz|bz2|zst)$/)) icon = 'file-cabinet';
		
		html += '<span class="nowrap" title="' + encode_attrib_entities(filename) + '">';
		icon = '<i class="mdi mdi-' + icon + '"></i>';
		
		if (link) {
			html += '<a href="' + link + '"' + (link.match(/^\#/) ? '' : ' target="_blank"') + '>';
			html += icon + '<span>' + filename + '</span></a>';
		}
		else {
			html += icon + filename;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceIP(ip) {
		// get nice ip address for display
		if (!ip) return config.ui.labels.not_available;
		return '<i class="mdi mdi-earth">&nbsp;</i><span data-private>' + app.formatIPAddress(ip) + '</span>';
	}
	
	getNiceArch(arch) {
		// get nice server architecture for display
		if (!arch) arch = config.ui.labels.unknown;
		var icon = arch.match(/64/) ? 'cpu-64-bit' : 'chip';
		return '<i class="mdi mdi-' + icon + '">&nbsp;</i>' + arch;
	}
	
	getNiceOS(os) {
		// get nice server operating system for display
		return '<i class="mdi mdi-harddisk">&nbsp;</i>' + os.platform + ' ' + os.distro + ' ' + os.release;
	}
	
	getNiceShortOS(os) {
		// get nice server operating system for display
		return '<i class="mdi mdi-harddisk">&nbsp;</i>' + os.distro + ' ' + os.release;
	}
	
	getNiceVirtText(virt) {
		// get plain text virtualization summary
		if (!virt || !virt.vendor) return config.ui.labels.none;
		var html = virt.vendor;
		if (virt.type || virt.location) {
			html += '(';
			var items = [];
			if (virt.type) items.push( virt.type );
			if (virt.location) items.push( virt.location );
			html += items.join(', ') + ')';
		}
		return html;
	}
	
	getNiceVirtualization(virt) {
		// get nice virtualization summary
		if (!virt || !virt.vendor) return config.ui.labels.none;
		var icon = virt.cloud ? 'cloud-outline' : 'layers-outline';
		var html = this.getNiceVirtText(virt);
		return '<i class="mdi mdi-' + icon + '">&nbsp;</i>' + html;
	}
	
	getNiceMemory(bytes) {
		// format bytes with memory-ish icon
		return '<i class="mdi mdi-memory">&nbsp;</i>' + get_text_from_bytes(bytes || 0);
	}
	
	getNiceCPUType(cpu) {
		// get nice cpu type with icon
		return '<i class="mdi mdi-developer-board">&nbsp;</i>' + cpu.combo || (cpu.vendor + ' ' + cpu.brand);
	}
	
	getNiceUptime(secs) {
		// get nice server uptime
		var nice_date = this.getNiceDateTimeText( time_now() - secs );
		secs -= (secs % 60); // floor to minute
		return '<span title="' + nice_date + '"><i class="mdi mdi-battery-clock-outline">&nbsp;</i>' + get_text_from_seconds(secs || 60, false, false) + '</span>';
	}
	
	getNiceInternalJobType(type) {
		// get nice icon + string for internal job type
		var html = '<span class="nowrap">';
		
		switch (type) {
			case 'storage': html += '<i class="mdi mdi-harddisk"></i><span>' + config.ui.labels.internal_job_types.storage + '</span>'; break;
			case 'timeline': html += '<i class="mdi mdi-chart-areaspline"></i><span>' + config.ui.labels.internal_job_types.timeline + '</span>'; break;
			case 'logs': html += '<i class="mdi mdi-script-text-outline"></i><span>' + config.ui.labels.internal_job_types.logs + '</span>'; break;
			case 'db': html += '<i class="mdi mdi-database"></i><span>' + config.ui.labels.internal_job_types.db + '</span>'; break;
			case 'maint': html += '<i class="mdi mdi-hammer-wrench"></i><span>' + config.ui.labels.internal_job_types.maint + '</span>'; break;
			case 'user': html += '<i class="mdi mdi-account"></i><span>' + config.ui.labels.internal_job_types.user + '</span>'; break;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceDate(epoch) {
		// format date according to user's prefs, add icon
		return '<i class="mdi mdi-calendar-today">&nbsp;</i>' + this.getNiceDateText(epoch);
	}
	
	getNiceDateText(epoch) {
		// format date according to user's prefs, plain text
		return this.formatDate(epoch, { 
			year: 'numeric',
			month: 'long',
			day: 'numeric'
		});
	}
	
	getNiceDateTime(epoch, secs) {
		// format date according to user's prefs, add icon
		// return '<i class="mdi mdi-calendar-clock">&nbsp;</i>' + this.getNiceDateTimeText(epoch);
		var dargs = get_date_args(epoch);
		var nargs = get_date_args( time_now() );
		var result = '<i class="mdi mdi-calendar-clock">&nbsp;</i>';
		
		if (nargs.yyyy_mm_dd == dargs.yyyy_mm_dd) {
			// today
			result += substitute(config.ui.labels.relative_time.today_at, { time: this.getNiceTimeText(epoch, secs) });
		}
		else {
			// some other day
			result += this.getNiceDateTimeText(epoch, secs);
		}
		
		return result;
	}
	
	getNiceDateTimeText(epoch, secs) {
		// format date according to user's prefs, plain text
		return this.formatDate(epoch, { 
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			// weekday: 'long',
			hour: 'numeric',
			minute: '2-digit',
			second: secs ? '2-digit' : false
		});
	}
	
	getShortDateTime(epoch, secs) {
		// format date according to user's prefs, add icon
		return '<i class="mdi mdi-calendar-clock">&nbsp;</i>' + this.getShortDateTimeText(epoch, secs);
	}
	
	getShortDateTimeText(epoch, secs) {
		// format date according to user's prefs, plain text
		return this.formatDate(epoch, { 
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			// weekday: 'long',
			hour: 'numeric',
			minute: '2-digit',
			second: secs ? '2-digit' : false
		});
	}
	
	getRelativeDateTime(epoch, secs) {
		var dargs = get_date_args(epoch);
		var nargs = get_date_args( time_now() );
		var result = '<i class="mdi mdi-calendar-clock">&nbsp;</i>';
		
		if (nargs.yyyy_mm_dd == dargs.yyyy_mm_dd) {
			// today
			result += substitute(config.ui.labels.relative_time.today_at, { time: this.getNiceTimeText(epoch, secs) });
		}
		else if ((dargs.yyyy_mm == nargs.yyyy_mm) && (dargs.mday == nargs.mday + 1)) {
			// tomorrow (in same month)
			result += substitute(config.ui.labels.relative_time.tomorrow_at, { time: this.getNiceTimeText(epoch, secs) });
		}
		else if ((dargs.yyyy_mm == nargs.yyyy_mm) && (dargs.mday == nargs.mday - 1)) {
			// yesterday (in same month)
			result += substitute(config.ui.labels.relative_time.yesterday_at, { time: this.getNiceTimeText(epoch, secs) });
		}
		else if (nargs.yyyy == dargs.yyyy) {
			// some other day in same year
			result += this.formatDate(epoch, { 
				// year: 'numeric',
				month: 'short',
				day: 'numeric',
				// weekday: 'long',
				hour: 'numeric',
				minute: '2-digit',
				second: secs ? '2-digit' : false
			});
		}
		else {
			// some other day in different year
			result += this.getShortDateTimeText(epoch, secs);
			// result += '<span title="' + this.getNiceDateTimeText(epoch) + '">' + this.getNiceDateText(epoch) + '</span>';
		}
		
		return result;
	}
	
	getNiceTimeText(epoch, secs) {
		// format time according to user's prefs, plain text
		return this.formatDate(epoch, { 
			hour: 'numeric',
			minute: '2-digit',
			second: secs ? '2-digit' : false
		});
	}
	
	getDateOptions(opts = {}) {
		// get combined date/time options with user locale settings
		return app.getDateOptions(opts);
	}
	
	formatDate(epoch, opts) {
		// format date and/or time according to user locale settings
		return app.formatDate(epoch, opts);
	}
	
	formatDateRange(start, end, opts) {
		// format date range based on user locale settings
		return app.formatDateRange(start, end, opts);
	}
	
	commify(number) {
		// Use the same formatter as shared pagination and picker counts.
		return commify(number);
	}
	
	getNiceDashNumber(value) {
		// format number for display in dash unit
		if (!value) value = 0;
		value = Math.round(value);
		
		if (value >= 1000000000) {
			return substitute(config.ui.labels.compact_number.billions, { count: short_float(value / 1000000000, 1) });
		}
		else if (value >= 1000000) {
			return substitute(config.ui.labels.compact_number.millions, { count: short_float(value / 1000000, 1) });
		}
		else if (value >= 1000) {
			return substitute(config.ui.labels.compact_number.thousands, { count: short_float(value / 1000, 1) });
		}
		else return value;
	}
	
	getTextFromSecondsShort(sec) {
		if (sec >= 31536000) return substitute(config.ui.labels.relative_time.short_units.years, { count: Math.floor(sec / 31536000) });
		if (sec >= 2592000) return substitute(config.ui.labels.relative_time.short_units.months, { count: Math.floor(sec / 2592000) });
		if (sec >= 86400) return substitute(config.ui.labels.relative_time.short_units.days, { count: Math.floor(sec / 86400) });
		if (sec >= 3600) return substitute(config.ui.labels.relative_time.short_units.hours, { count: Math.floor(sec / 3600) });
		if (sec >= 60) return substitute(config.ui.labels.relative_time.short_units.minutes, { count: Math.floor(sec / 60) });
		return substitute(config.ui.labels.relative_time.short_units.seconds, { count: Math.floor(sec / 1) });
	}
	
	getUserLocale() {
		// get user customized locale, default to current detected one
		var user = app.user;
		var ropts = Intl.DateTimeFormat().resolvedOptions();
		var [lang, reg] = ropts.locale.split(/\-/);
		if (!reg) reg = lang.toUpperCase();
		
		lang = user.language || lang;
		reg = user.region || reg;
		
		return lang + '-' + reg;
	}
	
	getUserTimezone() {
		// get user customized timezone, default to current detected one
		var user = app.user;
		var ropts = Intl.DateTimeFormat().resolvedOptions();
		return user.timezone || ropts.timeZone;
	}
	
	formatDateISO(epoch, tz) {
		// format date in YYYY-MM-DDThh:mm format, in custom timezone
		// suitable for a input type="datetime-local" field
		if (!tz) tz = this.getUserTimezone();
		var opts = this.getDateOptions({ year: 'numeric', month: '2-digit', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: tz });
		delete opts.locale; // ISO is always en-US
		var formatter = new Intl.DateTimeFormat('en-US', opts);
		
		var args = {};
		formatter.formatToParts( new Date(epoch * 1000) ).forEach( function(part) {
			if (part.type == 'literal') return;
			args[ part.type ] = part.value;
		} );
		
		if (args.month.length < 2) args.month = '0' + args.month;
		if (args.day.length < 2) args.day = '0' + args.day;
		if (args.hour.length < 2) args.hour = '0' + args.hour;
		if (args.minute.length < 2) args.minute = '0' + args.minute;
		
		return args.year + '-' + args.month + '-' + args.day + 'T' + args.hour + ':' + args.minute;
	}
	
	parseDateTZ(str, tz) {
		// parse a date in a specified IANA timezone
		// date should be in YYYY-MM-DD HH24:MI:SS format
		if (!str) return false;
		if (!tz) tz = this.getUserTimezone();
		
		var in_parts = str.split(/\D+/).map( function(part) { return parseInt(part); } );
		while (in_parts.length < 6) in_parts.push(0); // allow some bits to be omitted, e.g. seconds
		var orig_comp = in_parts.join('-'); // save for comparison
		in_parts[1]--; // convert month to 0-base
		
		// parse as UTC
		var epoch = Date.UTC.apply( Date, in_parts ) / 1000;
		var date = new Date( epoch * 1000 );
		
		// reformat into specified tz
		var opts = { year: 'numeric', month: '2-digit', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: tz };
		var formatter = new Intl.DateTimeFormat('en-US', opts);
		
		// compile date/time into named args
		var args = {};
		formatter.formatToParts(date).forEach( function(part) {
			if (part.type == 'literal') return;
			args[ part.type ] = parseInt( part.value );
		} );
		
		// reparse as UTC again, and apply offset based on the diff
		var adj_epoch = Date.UTC( args.year, args.month - 1, args.day, args.hour, args.minute, args.second ) / 1000;
		var diff = epoch - adj_epoch;
		epoch += diff;
		
		// now, in most cases this will be exactly correct, but due to DST and timezone rules, 2 days per year it sometimes isn't.
		// luckily, we have the original date/time we can compare against, and we're never off by more than 1 hour.
		// so try exact, then +/- 1 hour, and then +/- 30 minutes (for Lord Howe Island), until we get a match.
		var deltas = [0, 3600, -3600, 1800, -1800];
		
		for (var idx = 0, len = deltas.length; idx < len; idx++) {
			var new_date = new Date( (epoch + deltas[idx]) * 1000 );
			var new_args = {};
			formatter.formatToParts(new_date).forEach( function(part) {
				if (part.type == 'literal') return;
				new_args[ part.type ] = parseInt( part.value );
			} );
			var new_parts = [ new_args.year, new_args.month, new_args.day, new_args.hour, new_args.minute, new_args.second ];
			var new_comp = new_parts.join('-');
			if (new_comp === orig_comp) return new_date.getTime() / 1000;
		}
		
		// we couldn't get a match, i.e. a non-existent time
		return false;
	}
	
	formatDateTZ(epoch, template, tz) {
		// format date according to template and tz
		if (!epoch || !template) return false;
		var dargs = this.getDateArgsTZ(epoch, tz);
		
		dargs.yyyy = '' + dargs.year;
		dargs.mm = zeroPad(dargs.month, 2);
		dargs.dd = zeroPad(dargs.day, 2);
		dargs.hh = zeroPad(dargs.hour, 2);
		dargs.mi = zeroPad(dargs.minute, 2);
		dargs.ss = zeroPad(dargs.second, 2);
		
		return substitute( template, dargs );
	}
	
	getDateArgsTZ(epoch, tz) {
		// get date args in custom timezone
		// returns: { year, month, day, weekday, hour, minute, second, epoch, tz }
		// (everything is a number except tz, and month is 1-based)
		if (!tz) tz = this.getUserTimezone();
		var days = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };
		var opts = this.getDateOptions({ 
			year: 'numeric', 
			month: '2-digit', 
			day: 'numeric', 
			weekday: 'long', 
			hour: 'numeric', 
			minute: '2-digit', 
			second: '2-digit', 
			hourCycle: 'h23', 
			timeZone: tz 
		});
		delete opts.locale; // ISO is always en-US
		var formatter = new Intl.DateTimeFormat('en-US', opts);
		var args = { epoch, tz };
		
		formatter.formatToParts( new Date(epoch * 1000) ).forEach( function(part) {
			if (part.type == 'literal') return;
			if (part.type == 'weekday') args[ part.type ] = days[ part.value ];
			else args[ part.type ] = parseInt( part.value );
		} );
		
		return args;
	}
	
	showDateRangePicker(callback) {
		// show dialog for picking a date range
		var self = this;
		var args = this.args;
		var btn = ['check-circle', config.ui.buttons.accept];
		
		var html = '<div class="dialog_box_content scroll">';
		
		// start
		html += this.getFormRow({
			id: 'd_edr_start',
			content: this.getFormText({
				id: 'fe_edr_start',
				type: 'date',
				value: args.start || yyyy_mm_dd(0, '-'),
				'data-shrinkwrap': 1
			})
		});
		
		// end
		html += this.getFormRow({
			id: 'd_edr_end',
			content: this.getFormText({
				id: 'fe_edr_end',
				type: 'date',
				value: args.end || yyyy_mm_dd(0, '-'),
				'data-shrinkwrap': 1
			})
		});
		
		html += '</div>';
		Dialog.confirm( 'select_date_range', html, btn, function(result) {
			if (!result) return;
			app.clearError();
			
			if (!$('#fe_edr_start')[0].checkValidity()) return app.badField('#fe_edr_start');
			if (!$('#fe_edr_end')[0].checkValidity()) return app.badField('#fe_edr_end');
			
			args.start = $('#fe_edr_start').val();
			args.end = $('#fe_edr_end').val();
			
			var start = new Date( args.start + " 00:00:00" );
			var end = new Date( args.end + " 00:00:00" );
			if (start > end) return app.doError('invalid_date_range');
			
			Dialog.hide();
			callback();
		}); // confirm
	}
	
	getDateRangeQuery(key, value) {
		// get formatted epoch/3600 date range for DB queries
		// now, lasthour, today, yesterday, month, lastmonth, year, lastyear, older
		var query = '';
		var dargs = this.getDateArgsTZ( time_now() );
		
		switch (value) {
			case 'now':
				query += '' + key + ':' + time_now();
			break;
			
			case 'lasthour':
				var date_code = time_now() - 3600;
				query += '' + key + ':' + date_code;
			break;
			
			case 'today': 
				var epoch = this.parseDateTZ( dargs.year + '-' + dargs.month + '-' + dargs.day + ' 00:00:00' );
				query += '' + key + ':>=' + epoch;
			break;
			
			case 'yesterday': 
				var midnight = this.parseDateTZ( dargs.year + '-' + dargs.month + '-' + dargs.day + ' 00:00:00' ); // get epoch of midnight today
				var noon = this.parseDateTZ( dargs.year + '-' + dargs.month + '-' + dargs.day + ' 12:00:00' ); // get epoch of noon today
				var yesterday = noon - 86400; // subtract 1d for yesterday -- can be +/- 1 hour off
				dargs = this.getDateArgsTZ( yesterday ); // get dargs for yesterday
				var yesterday_midnight = this.parseDateTZ( dargs.year + '-' + dargs.month + '-' + dargs.day + ' 00:00:00' ); // get epoch of midnight yesterday
				query += '' + key + ':' + yesterday_midnight + '..' + Math.floor(midnight - 1);
			break;
			
			case 'month': 
				var cur_month = this.parseDateTZ( dargs.year + '-' + dargs.month + '-01 00:00:00' ); // get epoch of midnight on first month day
				query += '' + key + ':>=' + cur_month;
			break;
			
			case 'lastmonth':
				var cur_month = this.parseDateTZ( dargs.year + '-' + dargs.month + '-01 00:00:00' ); // get epoch of midnight on first month day
				var before = cur_month - (86400 * 15); // sometime in last month -- does not need to be exact
				dargs = this.getDateArgsTZ( before ); // get dargs for last month
				var last_month = this.parseDateTZ( dargs.year + '-' + dargs.month + '-01 00:00:00' ); // get epoch of midnight on first day of last month
				query += '' + key + ':' + last_month + '..' + Math.floor(cur_month - 1);
			break;
			
			case 'year': 
				var cur_year = this.parseDateTZ( dargs.year + '-01-01 00:00:00' ); // get epoch of midnight on first year day
				query += '' + key + ':>=' + cur_year;
			break;
			
			case 'lastyear':
				var cur_year = this.parseDateTZ( dargs.year + '-01-01 00:00:00' ); // get epoch of midnight on first year day
				var before = cur_year - (86400 * 180); // sometime in last year -- does not need to be exact
				dargs = this.getDateArgsTZ( before ); // get dargs for last year
				var last_year = this.parseDateTZ( dargs.year + '-01-01 00:00:00' ); // get epoch of midnight on first day of last year
				query += '' + key + ':' + last_year + '..' + Math.floor(cur_year - 1);
			break;
			
			case 'older':
				var cur_year = this.parseDateTZ( dargs.year + '-01-01 00:00:00' ); // get epoch of midnight on first year day
				var before = cur_year - (86400 * 180); // sometime in last year -- does not need to be exact
				dargs = this.getDateArgsTZ( before ); // get dargs for last year
				var last_year = this.parseDateTZ( dargs.year + '-01-01 00:00:00' ); // get epoch of midnight on first day of last year
				query += '' + key + ':<' + last_year;
			break;
			
			case 'custom':
				// custom date range stored in page args -- note: end is INCLUSIVE, so compensate here
				if (!this.args.start) this.args.start = yyyy_mm_dd(0, '-');
				if (!this.args.end) this.args.end = yyyy_mm_dd(0, '-');
				var start = this.parseDateTZ( this.args.start + ' 00:00:00' );
				var dargs = this.getDateArgsTZ( this.parseDateTZ( this.args.end + ' 12:00:00' ) + 86400 ); // next day after end
				var end = this.parseDateTZ( dargs.year + '-' + dargs.month + '-' + dargs.day + ' 00:00:00' ); // midnight on end date
				query += '' + key + ':' + start + '..' + Math.floor(end - 1);
			break;
		} // switch
		
		return query;
	}
	
	getNiceUserList(users, link, glue) {
		// get formatted user group
		var self = this;
		if (!glue) glue = ', ';
		if (typeof(users) == 'string') users = users.split(/\,\s*/);
		if (!users.length) return config.ui.labels.none_parens;
		return users.map( function(user) { return self.getNiceUser(user, link); } ).join(glue);
	}
	
	getNiceUser(user, link) {
		if (!user) return config.ui.labels.not_available;
		if (typeof(user) == 'string') {
			user = find_object( app.users, { username: user } ) || find_object( app.api_keys, { id: user } ) || user;
		}
		if ((typeof(user) == 'object') && user.key) {
			return this.getNiceAPIKey(user, link);
		}
		var username = user.username ? user.username : user;
		if (!username || (typeof(username) != 'string')) return config.ui.labels.not_available;
		
		if (!user.full_name && find_object(app.users, { username })) {
			user = find_object(app.users, { username });
		}
		if (typeof(user) == 'string') {
			user = { icon: 'account-outline' };
		}
		
		var html = '<span class="nowrap" data-private>';
		var icon = '<i class="mdi mdi-' + (user.icon || 'account') + '"></i>';
		if (link && user.full_name) {
			if (link === true) link = '#Users?sub=edit&username=' + username;
			html += '<a href="' + link + '">';
			html += icon + '<span>' + (user.full_name || username) + '</span></a>';
		}
		else {
			if (username == 'system') { username = '(System)'; icon = ''; }
			html += icon + (user.full_name || username);
		}
		html += '</span>';
		
		return html;
	}
	
	getJobDisplayArgs(job) {
		// get nice display args for job
		var event_title = config.ui.labels.not_available;
		var event_icon = '';
		
		var event = find_object( app.events, { id: job.event } );
		var plugin = find_object( app.plugins, { id: job.plugin } );
		
		if (plugin && (job.type == 'adhoc')) {
			if ('plabel' in job) {
				// new
				event_title = job.plabel || plugin.title;
				event_icon = job.picon || plugin.icon || 'power-plug-outline';
			}
			else {
				// legacy
				event_title = job.label || plugin.title;
				event_icon = job.icon || plugin.icon || 'power-plug-outline';
			}
		}
		else if (event) {
			event_title = job.plabel || event.title;
			event_icon = event.icon || ((event.type == 'workflow') ? 'clipboard-flow-outline' : 'file-clock-outline');
		}
		
		var icon = 'timer-outline';
		if (job.icon) icon = job.icon;
		else if (job.type == 'workflow') icon = 'clipboard-play-outline';
		else if (job.workflow) icon = 'clipboard-clock-outline';
		
		var state_code = (job.state || 'unknown').toLowerCase();
		var state = Object.hasOwn(config.ui.labels.job_states, state_code)
			? config.ui.labels.job_states[state_code] : toTitleCase(state_code.replace(/_/g, ' '));
		if (state_code == 'complete') state = substitute(config.ui.labels.relative_time.ago, {
			duration: get_text_from_seconds(app.epoch - job.completed, true, true)
		});
		
		var title = substitute(config.ui.labels.job_display_title, { id: String(job.id), event: String(event_title), state });
		
		return { icon, title, state, event_title, event_icon };
	}
	
	getNiceJob(job, link) {
		// get formatted job ID with icon, plus optional link
		if (!job) return config.ui.labels.none_parens;
		if (typeof(job) == 'string') {
			if (app.activeJobs[job]) job = app.activeJobs[job];
			else job = { id: job };
		}
		
		var nice_id = job.id;
		if (job.label && ((job.type != 'adhoc') || ('plabel' in job))) {
			nice_id = strip_html(job.label) + ' <span style="font-weight:normal;">(' + job.id + ')</span>';
		}
		
		var icon = '<i class="mdi mdi-timer-outline"></i>';
		if (job.suspended) icon = '<i class="mdi mdi-motion-pause-outline"></i>';
		else if (job.icon) icon = '<i class="mdi mdi-' + job.icon + '"></i>';
		else if (job.invisible) icon = '<i class="mdi mdi-selection-ellipse"></i>';
		else if (job.type == 'workflow') icon = '<i class="mdi mdi-clipboard-play-outline"></i>';
		else if (job.workflow) icon = '<i class="mdi mdi-clipboard-clock-outline"></i>';
		
		var html = '<span class="nowrap">';
		if (job.workflow && job.workflow.job) html += '<i class="mdi mdi-arrow-right-bottom-bold" title="' + encode_attrib_entities(config.ui.tooltips.workflow_sub_job) + '"></i>';
		if (link) {
			html += '<a href="#Job?id=' + job.id + '">';
			html += icon + '<span>' + nice_id + '</span></a>';
		}
		else {
			html += icon + nice_id;
		}
		
		html += '</span>';
		return html;
	}
	
	getNiceJobElapsedTime(job, abbrev, no_secondary) {
		// render nice elapsed time display
		var now = Math.floor( job.completed || app.epoch );
		var elapsed = job.elapsed || Math.max( 0, now - Math.floor(job.started) ) || 0;
		var icon = job.completed ? 'clock-check-outline' : 'progress-clock';
		var nice_time = '';
		
		if (elapsed < 1.0) {
			nice_time = substitute(abbrev ? config.ui.labels.relative_time.seconds_abbrev : config.ui.labels.relative_time.seconds, { count: short_float(elapsed) });
		}
		else {
			nice_time = get_text_from_seconds( elapsed, abbrev, no_secondary );
		}
		
		return '<i class="mdi mdi-' + icon + '">&nbsp;</i>' + nice_time;
	}
	
	getNiceJobProgressBar(job, extra_classes = []) {
		// render nice progress bar for job
		var html = '';
		var counter = Math.min(1, Math.max(0, job.progress || 1));
		var bar_width = this.bar_width || 100;
		var bar_units = 'px';
		var cx = Math.floor( counter * bar_width );
		var label = substitute(config.ui.labels.percent, { value: Math.floor((counter / 1.0) * 100) });
		var status_label = '';
		
		if (job.suspended) {
			extra_classes.push('pending');
			cx = 0;
			label = '<i class="mdi mdi-motion-pause-outline"></i>';
		}
		else switch (job.state) {
			case 'start_delay':
				extra_classes.push('pending');
				cx = 0;
				label = '<i class="mdi mdi-clock-outline"></i>';
			break;
			
			case 'retry_delay':
				extra_classes.push('pending');
				cx = 0;
				label = '<i class="mdi mdi-update"></i>';
			break;
			
			case 'queued':
				extra_classes.push('pending');
				cx = 0;
				label = '<i class="mdi mdi-tray-full"></i>';
			break;
			
			default:
				if (counter == 1.0) extra_classes.push('indeterminate');
			break;
		}
		
		if (job.status) {
			// job has custom status so "replace" progress bar with it
			extra_classes.push('status');
			bar_width = 'auto';
			bar_units = '';
			if ((counter > 0) && (counter < 1)) status_label = `<b>(${label})</b> `;
		}
		
		html += '<div class="progress_bar_container ' + extra_classes.join(' ') + '" style="width:' + bar_width + bar_units + ';" role="progressbar">';
			html += '<div class="progress_bar_label first_half" style="width:' + bar_width + bar_units + ';">' + label + '</div>';
			html += '<div class="progress_bar_inner" style="width:' + cx + 'px;">';
				html += '<div class="progress_bar_label second_half" style="width:' + bar_width + bar_units + ';">' + label + '</div>';
			html += '</div>';
			html += '<div class="progress_bar_status">' + status_label + (job.status || '') + '</div>';
		html += '</div>';
		
		return html;
	}
	
	updateJobProgressBar(job, $cont) {
		// update job progress bar
		if (typeof($cont) == 'string') $cont = this.div.find($cont);
		
		var counter = Math.min(1, Math.max(0, job.progress || 1));
		var bar_width = this.bar_width || 100;
		var cx = Math.floor( counter * bar_width );
		var label = substitute(config.ui.labels.percent, { value: Math.floor((counter / 1.0) * 100) });
		var indeterminate = !!(counter == 1.0);
		var status = !!job.status;
		
		var pending = !!((job.state == 'start_delay') || (job.state == 'retry_delay') || (job.state == 'queued') || job.suspended);
		if (pending) { 
			cx = 0; 
			label = ''; 
			indeterminate = false; 
			
			if (job.suspended) label = '<i class="mdi mdi-motion-pause-outline"></i>';
			else if (job.state == 'start_delay') label = '<i class="mdi mdi-clock-outline"></i>';
			else if (job.state == 'retry_delay') label = '<i class="mdi mdi-update"></i>';
			else if (job.state == 'queued') label = '<i class="mdi mdi-tray-full"></i>';
		}
		
		// skip animation if going from indeterminate to determinate
		if ($cont.hasClass('indeterminate') && !indeterminate) {
			$cont.find('.progress_bar_inner').css('width', '0px').get(0).offsetWidth;
		}
		
		$cont.toggleClass('indeterminate', indeterminate);
		$cont.toggleClass('pending', pending);
		$cont.toggleClass('status', status);
		
		$cont.find('.progress_bar_inner').css('width', '' + cx + 'px');
		$cont.find('.progress_bar_label').html( label );
		if (status) {
			var status_label = ((counter > 0) && (counter < 1)) ? `<b>(${label})</b> ` : '';
			$cont.css('width', 'auto').find('.progress_bar_status').html( status_label + strip_html(job.status) );
		}
	}
	
	getNiceProgressBar(amount = 0, extra_classes = '', show_label = false) {
		// render nice progress bar for arbitrary value
		var html = '';
		var counter = Math.min(1, Math.max(0, amount || 1));
		var bar_width = this.bar_width || 100;
		if (extra_classes.match(/\b(wider)\b/)) bar_width = 150;
		var cx = Math.floor( counter * bar_width );
		var label = substitute(config.ui.labels.percent, { value: Math.floor((counter / 1.0) * 100) });
		var extra_attribs = show_label ? '' : ('title="' + encode_attrib_entities(label) + '"');
		var indeterminate = !!(counter == 1.0);
		if (indeterminate && !extra_classes.match(/\b(static)\b/)) extra_classes += ' indeterminate';
		
		html += '<div class="progress_bar_container ' + extra_classes + '" style="width:' + bar_width + 'px; margin:0;" ' + extra_attribs + ' role="progressbar">';
			if (show_label) html += '<div class="progress_bar_label first_half" style="width:' + bar_width + 'px;">' + label + '</div>';
			html += '<div class="progress_bar_inner" style="width:' + cx + 'px;">';
				if (show_label) html += '<div class="progress_bar_label second_half" style="width:' + bar_width + 'px;">' + label + '</div>';
			html += '</div>';
		html += '</div>';
		
		return html;
	}
	
	updateProgressBar(amount, $cont) {
		// update generic progress bar
		if (typeof($cont) == 'string') $cont = this.div.find($cont);
		
		var counter = Math.min(1, Math.max(0, amount || 1));
		var bar_width = this.bar_width || 100;
		if ($cont.hasClass('wider')) bar_width = 150;
		var cx = Math.floor( counter * bar_width );
		var label = substitute(config.ui.labels.percent, { value: Math.floor((counter / 1.0) * 100) });
		var indeterminate = !!(counter == 1.0);
		
		$cont.toggleClass('indeterminate', indeterminate);
		$cont.find('.progress_bar_inner').css('width', '' + cx + 'px');
		$cont.find('.progress_bar_label').html( label );
	}
	
	getNiceJobRemainingTime(job, abbrev) {
		// get nice job remaining time, using elapsed and progress
		var elapsed = Math.floor( Math.max( 0, app.epoch - job.started ) );
		var progress = job.progress || 0;
		if ((elapsed >= 10) && (progress > 0) && (progress < 1.0)) {
			var sec_remain = Math.floor(((1.0 - progress) * elapsed) / progress);
			return '<i class="mdi mdi-update">&nbsp;</i>' + get_text_from_seconds( sec_remain, abbrev, true );
		}
		else return config.ui.labels.not_available;
	}
	
	getNiceJobState(job) {
		// get nice job state given job
		// (states: queued, start_delay, retry_delay, ready, starting, active, finishing, complete)
		var states = config.ui.labels.job_states;
		var state_code = job.state || 'unknown';
		var nice_state = Object.hasOwn(states, state_code) ? states[state_code] : ucfirst(state_code);
		var now = app.epoch;
		var icon = 'progress-question';
		var clicky = '';
		
		switch (job.state) {
			case 'queued': 
				icon = 'tray-full'; 
				if (job.position && job.priority) nice_state = substitute(states.queued_position_priority, { position: job.position });
				else if (job.position) nice_state = substitute(states.queued_position, { position: job.position });
				else if (job.priority) nice_state = states.queued_priority;
			break;
			
			case 'start_delay':
			case 'retry_delay':
				icon = (job.state == 'start_delay') ? 'clock-fast' : 'update';
				if (job.until && (job.until > now)) {
					nice_state = substitute(states.delay_remaining, { state: nice_state, duration: get_text_from_seconds(job.until - now, true, true) });
				}
				if (app.hasPrivilege('run_jobs')) clicky = `$P().doSkipJobDelay('${job.id}')`;
			break;
			
			case 'ready': icon = 'play-speed'; break;
			case 'starting': icon = 'motion-play'; break;
			case 'active': icon = 'motion-play-outline'; break;
			case 'finishing': icon = 'progress-check'; break;
			case 'complete': icon = 'check-circle-outline'; break;
		}
		
		// special case: If job is complete but not final, it's actually still finishing
		if ((job.state == 'complete') && !job.final) { icon = 'progress-check'; nice_state = states.finishing; clicky = ''; }
		
		// special case for suspended job
		if (job.suspended && !job.final) { icon = 'motion-pause-outline'; nice_state = config.ui.labels.suspended; clicky = ''; }
		
		if (clicky) return `<span class="nowrap link danger" onClick="${clicky}"><i class="mdi mdi-${icon}"></i>${nice_state}</span>`;
		else return '<i class="mdi mdi-' + icon + '">&nbsp;</i>' + nice_state;
	}
	
	getNiceJobAvgCPU(job) {
		// avg cpu for display
		var cpu_avg = 0;
		if (!job.cpu) job.cpu = {};
		if (job.cpu.total && job.cpu.count) {
			cpu_avg = Math.round( job.cpu.total / job.cpu.count );
		}
		return substitute(config.ui.labels.percent, { value: cpu_avg });
	}
	
	getNiceJobAvgMem(job) {
		// avg mem for display
		var mem_avg = 0;
		if (!job.mem) job.mem = {};
		if (job.mem.total && job.mem.count) {
			mem_avg = Math.floor( job.mem.total / job.mem.count );
		}
		return get_text_from_bytes(mem_avg);
	}
	
	getJobResultArgs(job) {
		var icon = '';
		var ocon = ''; // ocon == "outline icon"
		var color = '';
		var results = config.ui.labels.job_results;
		var text = '';
		
		if (!job.final) {
			icon = 'progress-clock';
			ocon = icon;
			color = 'blue';
			text = results.in_progress;
		}
		else if (job.replay) {
			icon = 'replay';
			ocon = icon;
			color = 'cyan';
			text = results.replay;
		}
		else if (!job.code) {
			icon = 'check-circle';
			ocon = icon + '-outline';
			color = 'green';
			text = results.success;
		}
		else if (job.retried) {
			icon = 'redo-variant';
			ocon = icon;
			color = 'orange';
			text = results.retried;
		}
		else switch(job.code) {
			case 'warning': icon = 'alert-rhombus'; ocon = icon + '-outline'; color = 'yellow'; text = results.warning; break;
			case 'critical': icon = ocon = 'fire-alert'; color = 'purple'; text = results.critical; break;
			case 'abort': icon = ocon = 'cancel'; color = 'gray'; text = results.aborted; break;
			
			default:
				icon = 'alert-decagram';
				ocon = icon + '-outline';
				color = 'red';
				text = results.error;
			break;
		}
		
		return { icon, ocon, color, text };
	}
	
	getNiceJobResult(job) {
		// color label + icon for job result
		var args = this.getJobResultArgs(job);
		return '<span class="color_label ' + args.color + ' nowrap"><i class="mdi mdi-' + args.icon + '"></i>' + args.text + '</span>';
	}
	
	getNiceActionResult(action) {
		// color label + icon for action result
		var icon = 'check-circle';
		var color = 'green';
		var text = config.ui.labels.job_results.success;
		
		if (action.code) {
			icon = 'alert-decagram';
			color = 'red';
			text = config.ui.labels.job_results.error;
		}
		
		return '<span class="color_label ' + color + ' nowrap"><i class="mdi mdi-' + icon + '"></i>' + text + '</span>';
	}
	
	getNiceJobSource(job) {
		// get nice job source
		var source_id = '';
		
		if (job.source.match(/scheduler/i)) {
			if (job.stype) {
				var stype = find_object( config.ui.menus.event_trigger_type_menu, { id: job.stype } );
				if (stype) return `<i class="mdi mdi-${stype.icon}">&nbsp;</i>${stype.title}`;
			}
			if (job.splugin) return this.getNicePlugin(job.splugin, true);
			else source_id = 'scheduler';
		}
		else if (job.source.match(/(plugin)/i)) {
			return '' + this.getNicePlugin(job.splugin, true) + '';
		}
		else if (job.source.match(/(user|manual)/i)) {
			return '' + this.getNiceUser(job.username, true) + '';
		}
		else if (job.source.match(/key/i)) {
			return '' + this.getNiceAPIKey(job.username, true) + '';
		}
		else if (job.source.match(/action/i)) {
			source_id = 'action';
		}
		else if (job.source.match(/alert/i)) {
			source_id = 'alert';
		}
		else if (job.source.match(/workflow/i)) {
			source_id = 'workflow';
		}
		else if (job.source.match(/magic/i)) {
			source_id = 'magic';
		}
		else if (job.source.match(/startup/i)) {
			source_id = 'startup';
		}
		else if (job.source.match(/activity/i)) {
			return '<i class="mdi mdi-history">&nbsp;</i>' + config.ui.labels.system_activity;
		}
		var source = find_object(config.ui.job_source_types, { id: source_id });
		if (source) return `<i class="mdi mdi-${source.icon}">&nbsp;</i>${source.title}`;
		return config.ui.labels.unknown_parens;
	}
	
	getNiceJobSourceList(sources) {
		// get formatted (generic) source list from array of strings
		var self = this;
		if (!sources || !sources.length) return config.ui.labels.none_parens;
		
		return sources.map( function(source) {
			var source_def = find_object( config.ui.job_source_types, { id: source } );
			if (source_def) return `<i class="mdi mdi-${source_def.icon}">&nbsp;</i>${source_def.title}`;
			else return ucfirst(source);
		} ).join(', ');
	}
	
	getNiceJobResultLink(job) {
		// color label + icon for job result
		var args = this.getJobResultArgs(job);
		var url = '#Job?id=' + job.id;
		var tooltip = job.completed ? this.getNiceDateTimeText(job.completed, true) : "";
		var text = args.text;
		
		if (job.completed && ((app.epoch - job.completed) >= 60)) {
			var age = substitute(config.ui.labels.relative_time.ago, { duration: this.getTextFromSecondsShort(app.epoch - job.completed) });
			text = substitute(config.ui.labels.job_result_with_age, { result: text, age });
		}
		
		return '<span class="color_label ' + args.color + ' nowrap linky" onClick="Nav.go(\'' + url + '\')" title="' + tooltip + '">' + 
			'<i class="mdi mdi-' + args.icon + '"></i>' + text + '</span>';
	}
	
	getUsersEditingEvent(event) {
		// locate all users editing event (besides us)
		if (!app.socketNav) return [];
		var users = {};
		var found = 0;
		
		Object.values(app.socketNav).forEach( function(socket) {
			if (!socket.loc || !socket.loc.query) return; // sanity
			if ((socket.username != app.username) && (socket.loc.query.sub == 'edit') && (socket.loc.query.id == event.id)) {
				users[ socket.username ] = 1;
				found++;
			}
		} );
		if (!found) return [];
		
		var user_list = Object.keys(users).map( username => {
			var user = find_object( app.users, { username } );
			return user ? user : { username: username, full_name: username };
		} );
		
		return user_list;
	}
	
	getNiceEventStatus(event) {
		// get pretty event status (active jobs or last result)
		var num_jobs = 0;
		var last_job_id = '';
		for (var job_id in app.activeJobs) {
			var job = app.activeJobs[job_id];
			if (job.event == event.id) { num_jobs++; last_job_id = job.id; }
		}
		var nice_status = config.ui.labels.idle;
		var event_state = get_path( app.state, 'events/' + event.id );
		
		var users = this.getUsersEditingEvent(event);
		if (users.length) {
			var tooltip = substitute(config.ui.tooltips.event_being_edited_by, { users: users.map(user => user.full_name).join(', ') });
			nice_status = '<span class="color_label cyan nowrap" title="' + encode_attrib_entities(tooltip) + '"><i class="mdi mdi-account-edit"></i>' + config.ui.labels.event_editing + '</span>';
		}
		else if (num_jobs) {
			var url = (num_jobs > 1) ? ('#Events?sub=view&id=' + event.id) : ('#Job?id=' + last_job_id);
			nice_status = '<span class="color_label blue nowrap linky" onClick="Nav.go(\'' + url + '\')"><i class="mdi mdi-autorenew mdi-spin"></i>' + substitute(config.ui.labels.event_active_jobs, { count: num_jobs }) + '</span>';
		}
		else if (!num_jobs && event_state && event_state.last_job) {
			nice_status = this.getNiceJobResultLink({ 
				id: event_state.last_job, 
				code: event_state.last_code, 
				completed: event_state.last_completed || 0, 
				final: true 
			});
		}
		
		return nice_status;
	}
	
	getNiceLimitSource(source) {
		// get formatted limit source
		var icon = '';
		var labels = config.ui.labels.action_sources;
		var title = Object.hasOwn(labels, source) ? labels[source] : ucfirst(source);
		
		switch (source) {
			case 'event': icon = 'file-clock-outline'; break;
			case 'workflow': icon = 'clipboard-flow-outline'; break;
			case 'category': icon = 'folder-open-outline'; break;
			case 'universal': icon = 'earth'; break;
		}
		
		return '<i class="mdi mdi-' + icon + '">&nbsp;</i>' + title;
	}
	
	getNiceActionSource(source) {
		// get formatted action source
		var icon = '';
		var labels = config.ui.labels.action_sources;
		var title = Object.hasOwn(labels, source) ? labels[source] : ucfirst(source);
		
		switch (source) {
			case 'job': icon = 'timer-outline'; break;
			case 'event': icon = 'file-clock-outline'; break;
			case 'workflow': icon = 'clipboard-flow-outline'; break;
			case 'alert': icon = 'bell-outline'; break;
			case 'category': icon = 'folder-open-outline'; break;
			case 'group': icon = 'server-network'; break;
			case 'universal': icon = 'earth'; break;
		}
		
		return '<i class="mdi mdi-' + icon + '">&nbsp;</i>' + title;
	}
	
	getShortHotKeyListText(keys, glue = ', ') {
		// get text list of hot keys
		var self = this;
		if (!keys || !keys.length) return '';
		return keys.map( function(key) { return KeySelect.getShortKeyLabel(key); } ).join(glue);
	}
	
	getNiceHotKeyList(keys, glue = ', ') {
		// get nice list of hot keys
		var self = this;
		if (!keys || !keys.length) return '';
		return keys.map( function(key) { return self.getNiceHotKey(key); } ).join(glue);
	}
	
	getNiceHotKey(key) {
		// get nice hot key for display
		var label = KeySelect.getKeyLabel(key);
		return `<span class="hot_key">${label}</span>`;
	}
	
	getNiceLanguage(id) {
		var def = find_object( app.config.intl.languages, { id: id } );
		return def ? def.title : id;
	}
	
	getNiceRegion(id) {
		var def = find_object( app.config.intl.regions, { id: id } );
		return def ? def.title : id;
	}
	
	getNiceNumberingSystem(id) {
		var def = find_object( app.config.intl.numberingSystems, { id: id } );
		return def ? def.title : id;
	}
	
	getNiceHourCycle(id) {
		var def = find_object( app.config.intl.hourCycles, { id: id } );
		return def ? def.title : id;
	}
	
	selfNav(args) {
		// construct nav URI to current page, but with new args
		return '#' + this.ID + compose_query_string(args);
	}
	
	selfMergeNav(args) {
		// costruct nav URI to current page, but with new args merged in with current args
		return this.selfNav(merge_objects(this.args, args));
	}
	
	getCategoriesForMenu() {
		// get colored categories for drop-down menu
		return app.categories.map( function(cat) {
			var clr = cat.color || 'plain';
			return { ...cat, class: `clr_${cat.color}` };
		} );
	}
	
	getCategorizedEvents(all_events) {
		// get list of categorized events for menu
		// sorted by category, then by title
		var last_cat_id = '';
		var cat_map = obj_array_to_hash( app.categories, 'id' );
		
		var events = deep_copy_object(all_events || app.events).sort( function(a, b) {
			if (a.category == b.category) {
				return a.title.toLowerCase().localeCompare( b.title.toLowerCase() );
			}
			else {
				var cat_a = cat_map[ a.category ] || { sort_order: 99999 };
				var cat_b = cat_map[ b.category ] || { sort_order: 99999 };
				return (cat_a.sort_order < cat_b.sort_order) ? -1 : 1;
			}
		} );
		
		events.forEach( function(event) {
			var default_icon = 'file-clock-outline';
			
			// pick default icon based on event attributes
			if (event.type == 'workflow') {
				default_icon = 'clipboard-flow-outline';
				if (find_object(event.actions || [], { type: 'run_event', enabled: true })) default_icon = 'clipboard-arrow-right';
				if (!event.enabled) default_icon = 'clipboard-outline';
			}
			else {
				if (find_object(event.actions || [], { type: 'run_event', enabled: true })) default_icon = 'file-move';
				if (!event.enabled) default_icon = 'file-outline';
			}
			
			if (!event.icon) event.icon = default_icon;
			
			var category = cat_map[ event.category ];
			if (category && category.color) {
				event.class = `clr_${category.color}`;
			}
			
			if (event.category != last_cat_id) {
				last_cat_id = event.category;
				var cat = cat_map[ event.category ] || { title: event.category };
				event.group = cat.title;
			}
		} );
		
		return events;
	}
	
	getCategorizedServers(inc_offline) {
		// get list of categorized servers for menu
		// sorted by group, then by title/hostname
		var last_grp_id = '';
		var grp_map = obj_array_to_hash( app.groups, 'id' );
		var servers = Object.values(app.servers).map( function(server) { return { ...server }; } );
		
		// optionally merge in recently offline servers
		if (inc_offline) {
			for (var server_id in app.serverCache) {
				if (!app.servers[server_id]) {
					var server = app.serverCache[server_id];
					servers.push( merge_objects(server, { offline: true, icon: server.icon || 'close-network-outline' }) );
				}
			}
		}
		
		servers.sort( function(a, b) {
			if (a.groups[0] == b.groups[0]) {
				return (a.title || a.hostname).toLowerCase().localeCompare( (b.title || b.hostname).toLowerCase() );
			}
			else {
				var grp_a = grp_map[ a.groups[0] ] || { sort_order: 99999 };
				var grp_b = grp_map[ b.groups[0] ] || { sort_order: 99999 };
				return (grp_a.sort_order < grp_b.sort_order) ? -1 : 1;
			}
		} );
		
		servers.forEach( function(server) {
			server.title = server.title || app.formatHostname(server.hostname);
			server.icon = server.icon || 'router-network';
			
			if (server.groups[0] != last_grp_id) {
				last_grp_id = server.groups[0];
				var grp = grp_map[ server.groups[0] ] || { title: server.groups[0] };
				server.group = grp.title;
			}
		} );
		
		return servers;
	}
	
	getFormIDCopier() {
		return `<div class="form_suffix_icon mdi mdi-clipboard-text-outline" title="${encode_attrib_entities(config.ui.tooltips.copy_id)}" onClick="$P().copyFormID(this)"></div>`;
	}
	
	// Utilities for working with CSV lists in database records
	
	recordAddTagCSV(tags_csv, tag) {
		// add a tag to a CSV list, preventing dupes, preserving order
		// return the new CSV list
		var tags = tags_csv ? tags_csv.split(/\,\s*/) : [];
		if (!tags.includes(tag)) tags.push(tag);
		return tags.join(', ');
	}
	
	recordRemoveTagCSV(tags_csv, tag) {
		// remove a tag from a CSV list, preventing dupes, preserving order
		// return the new CSV list
		var tags = tags_csv ? tags_csv.split(/\,\s*/) : [];
		var idx = tags.indexOf(tag);
		if (idx > -1) tags.splice(idx, 1);
		return tags.join(', ');
	}
	
	doQuickSearch(value) {
		// perform quick search, pages can override this
		Nav.go( '#Search?query=' + encodeURIComponent(value) );
	}
	
	// Box Buttons Floater:
	
	setupBoxButtonFloater(initially_visible) {
		// float box buttons if original is offscreen
		if (app.mobile) return;
		this.boxButtons = this.div.find('.box_buttons').last();
		
		// add hover tooltips to mobile_collapse buttons
		this.boxButtons.find('.button.mobile_collapse').each( function() {
			var $this = $(this);
			$this.attr('title', $this.find('span').text() );
		} );
		
		// delete previous if leftover
		if (this.boxFloater) this.boxFloater.remove();
		
		var $copy = this.boxButtons.clone();
		$copy.addClass('floater');
		if (!initially_visible) $copy.addClass('hidden').addClass('gone');
		this.div.append( $copy );
		
		this.boxFloater = $copy;
		this.updateBoxButtonFloaterState();
		this.updateBoxButtonFloaterPosition();
	}
	
	isRectVisible(rect) {
		// check if box buttons div is within the current viewport
		// var rect = this.boxButtons[0].getBoundingClientRect();
		
		if (rect.width == 0) return false;
		if (rect.height == 0) return false;
		if (rect.right < 0) return false;
		if (rect.left >= window.innerWidth) return false;
		if (rect.bottom < 0) return false;
		if (rect.top >= window.innerHeight) return false;
		
		return true;
	}
	
	updateBoxButtonFloaterPosition() {
		// update position of floater, called on resize
		if (!this.boxButtons || !this.boxFloater) return;
		
		var box = this.boxButtons[0].getBoundingClientRect();
		this.boxFloater.css({ left: box.left - 1, top: window.innerHeight - box.height, width: box.width + 2 });
	}
	
	updateBoxButtonFloaterState() {
		// update state of floater, and manage fade in/out
		// called on scroll
		var self = this;
		if (!this.boxButtons || !this.boxFloater) return;
		
		var box = this.boxButtons[0].getBoundingClientRect();
		var isVisible = this.isRectVisible(box);
		
		if (isVisible) {
			// box buttons are onscreen, so floater should go away
			if (!this.boxFloater.hasClass('hidden')) {
				this.boxFloater.addClass('hidden');
				setTimeout( function() { self.boxFloater.addClass('gone'); }, 400 );
			}
		}
		else {
			// box buttons are offscreen, so floater should be visible
			if (this.boxFloater.hasClass('gone')) {
				this.boxFloater.removeClass('gone');
				this.boxFloater.css({ left: box.left - 1, top: window.innerHeight - box.height, width: box.width + 2 });
				this.boxFloater[0].offsetWidth; // trigger dom reflow
			}
			if (this.boxFloater.hasClass('hidden')) this.boxFloater.removeClass('hidden');
		}
	}
	
	cleanupBoxButtonFloater() {
		// remove our mess
		if (this.boxFloater) this.boxFloater.remove();
		delete this.boxButtons;
		delete this.boxFloater;
	}
	
	buildOptGroup(items, title, default_icon, id_prefix) {
		// build makeshift optgroup for form-menu-single
		var opts = deep_copy_object(items);
		if (opts[0]) opts[0].group = title;
		
		opts.forEach( function(opt) {
			if (id_prefix) opt.id = id_prefix + opt.id;
			if (!opt.icon && default_icon) opt.icon = default_icon;
		} );
		
		return opts;
	}
	
	buildJobFilterOpts() {
		// Insert user tags between the stock result filters and system tags.
		return deep_copy_object(config.ui.menus.job_filter_results).concat(
			this.buildOptGroup(app.tags, config.ui.menu_bits.job_filter_tags, 'tag-outline', 't_'),
			deep_copy_object(config.ui.menus.job_filter_system_tags)
		);
	}
	
	buildServerOptGroup(title, default_icon, inc_versions) {
		// build menu group specifically for servers
		// sorted properly, with labels and icons
		var self = this;
		var servers = Object.values(app.servers).sort( 
			function(a, b) {
				return ( a.title || a.hostname ).localeCompare( b.title || b.hostname );
			} 
		).map( 
			function(server) {
				var title = server.title || app.formatHostname(server.hostname);
				var icon = self.getNiceServerIcon(server);
				if (inc_versions) title = substitute(config.ui.menu_bits.server_with_version, { title, version: String(server.info.satellite) });
				return merge_objects( server, { title, icon } );
			}
		);
		
		return this.buildOptGroup( servers, title || config.ui.menu_bits.server_group_heading, default_icon || 'router-network' );
	}
	
	getNiceServerIcon(server, default_icon = 'router-network') {
		// get suitable icon for server, honor custom icon
		if (server.icon) return server.icon;
		if (server.info && server.info.virt && server.info.virt.vendor && (server.info.virt.vendor == 'Docker')) {
			return 'docker';
		}
		
		var icon = default_icon;
		
		if (server.info && server.info.platform) {
			switch (server.info.platform) {
				case 'win32': icon = 'microsoft-windows'; break;
				case 'darwin': icon = 'apple'; break;
				// case 'linux': icon = 'penguin'; break;
			}
		}
		
		return icon;
	}
	
	// Job Utilities
	
	doSkipJobDelay(job_id) {
		// show dialog to skip job delay
		var self = this;
		var job = app.activeJobs[job_id];
		if (!job) return app.doError('active_job_not_found', { id: encode_entities(job_id) });
		
		var args = this.getJobDisplayArgs(job);
		var btn = ['clock-fast', config.ui.buttons.skip_delay];
		var html = substitute(config.ui.messages.skip_job_delay_confirm, { job: encode_entities(args.title) });
		
		Dialog.confirmDanger( 'skip_job_delay', html, btn, function(result) {
			if (!result) return;
			app.clearError();
			Dialog.showProgress( 1.0, 'skip_job_delay' );
			
			app.api.post( 'app/job_skip_delay', { id: job_id }, function(resp) {
				Dialog.hideProgress();
				app.showMessage('success', 'job_delay_skipped');
			} ); // api.post
		} ); // confirm
	}
	
	doAbortJob(job_id) {
		// abort any active job in any state
		var self = this;
		var job = app.activeJobs[job_id];
		if (!job) return app.doError('active_job_not_found', { id: encode_entities(job_id) });
		
		var args = this.getJobDisplayArgs(job);
		var btn = ['alert-decagram', config.ui.buttons.abort];
		var html = substitute(config.ui.messages.abort_job_confirm, { job: encode_entities(args.title) });
		
		Dialog.confirmDanger( 'abort_job', html, btn, function(result) {
			if (!result) return;
			app.clearError();
			Dialog.showProgress( 1.0, 'abort_job' );
			
			app.api.post( 'app/abort_job', { id: job_id }, function(resp) {
				Dialog.hideProgress();
				app.showMessage('success', 'job_aborted');
			} ); // api.post
		} ); // confirm
	}
	
	// Upcoming Job Prediction
	
	predictUpcomingJobs(opts) {
		// simulate schedule for predicting future jobs
		// opts: { events, duration, burn, max, progress, callback }
		if (!opts.start) opts.start = normalize_time( Math.floor(app.epoch), { sec: 0 } ) + 60; // next minute
		if (!opts.duration) opts.duration = 86400; // default 24 hours
		if (!opts.burn) opts.burn = 16; // default 16ms cpu time per chunk
		if (!opts.max) opts.max = 10000; // max 10k jobs in array
		
		opts.epoch = opts.start; // starting time
		opts.end = opts.start + opts.duration; // where to stop (inclusive)
		opts.jobs = []; // output jobs
		opts.formatters = {}; // intl formatters
		
		opts.events = deep_copy_object(opts.events).filter( function(event) { 
			if (!event.enabled) return false;
			if (!event.triggers || !event.triggers.length) return false; // on-demand
			
			// check for disabled category
			var category = find_object( app.categories, { id: event.category } );
			if (!category.enabled) return false;
			
			// check for disabled plugin
			if (event.plugin && !event.plugin.match(/^_/)) {
				var plugin = find_object( app.plugins, { id: event.plugin } );
				if (plugin && !plugin.enabled) return false;
			}
			
			// process triggers
			var triggers = event.triggers.filter( function(trigger) { return trigger.enabled; } );
			var schedules = triggers.filter( function(trigger) { return trigger.type.match(/^(schedule|single|interval)$/); } );
			if (!schedules.length) return false;
			
			// quiet (invisible) mode
			var quiet = find_object( triggers, { type: 'quiet' } );
			if (quiet && quiet.invisible) {
				if (!app.isAdmin() || !app.user.admin_show_invisibles) return false;
				event.invisible = true;
			}
			
			// setup all unique timezones (intl formatters)
			schedules.forEach( function(trigger) {
				if (trigger.type != 'schedule') return;
				var tz = trigger.timezone || app.config.tz;
				if (tz in opts.formatters) return; // already setup
				
				opts.formatters[tz] = new Intl.DateTimeFormat('en-US', 
					{ year: 'numeric', month: '2-digit', day: 'numeric', weekday: 'long', hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: tz }
				);
			} );
			
			// store some props for fast access below
			event.schedules = schedules;
			event.ranges = triggers.filter( function(trigger) { return (trigger.type == 'range') || (trigger.type == 'blackout'); } );
			event.plugin_trigger = find_object( triggers, { type: 'plugin', enabled: true } );
			event.nth_trigger = find_object( triggers, { type: 'nth', enabled: true } );
			event.day_limits = find_objects( event.limits || [], { type: 'day', enabled: true } ) || [];
			
			// add deep copies of event stats and state, so we can simulate mutations
			event.stats = deep_copy_object( get_path( app.stats.currentDay, 'events.' + event.id ) || {} );
			event.state = deep_copy_object( get_path( app.state, 'events.' + event.id ) || {} );
			
			// if we have day_limits, we need a formatter for the server timezone (whew!)
			if (event.day_limits.length && !opts.formatters[ app.config.tz ]) {
				opts.formatters[ app.config.tz ] = new Intl.DateTimeFormat('en-US', 
					{ year: 'numeric', month: '2-digit', day: 'numeric', weekday: 'long', hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: app.config.tz }
				);
			}
			
			event.count = 0;
			
			return true;
		} ); // filter events
		
		if (!opts.events.length) return opts.callback([]);
		
		this.currentPrediction = opts;
		this.predictNextChunk();
	}
	
	predictNextChunk() {
		// predict one chunk of upcoming jobs (limit CPU burn)
		var self = this;
		var opts = this.currentPrediction;
		if (!opts) return; // sanity
		
		if (!this.active) {
			// user navigated away from page -- abort!
			delete this.currentPrediction;
			return;
		}
		
		var pstart = performance.now();
		var date = new Date();
		var tzargs = {};
		var days = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };
		
		do {
			// predict jobs for current minute
			date.setTime( opts.epoch * 1000 );
			
			// convert date to all unique timezones we care about and argify it
			// { month: 11, day: 29, weekday: 2, year: 2022, hour: 22, minute: 29 }
			for (var tz in opts.formatters) {
				if (!tzargs[tz]) tzargs[tz] = {};
				
				opts.formatters[tz].formatToParts(date).forEach( function(part) {
					if (part.type == 'literal') return;
					if (part.type == 'weekday') tzargs[tz][ part.type ] = days[ part.value ];
					else tzargs[tz][ part.type ] = parseInt( part.value );
				} );
				
				// include reverse-month-day (rday): -1 is last day of month, -2 is 2nd-to-last day, etc.
				tzargs[tz].rday = (tzargs[tz].day - app.getLastDayInMonth( tzargs[tz].year, tzargs[tz].month )) - 1;
			}
			
			// keep track of day rollovers for day_limits
			var is_server_midnight = false;
			if (tzargs[app.config.tz] && (tzargs[app.config.tz].hour == 0) && (tzargs[app.config.tz].minute == 0)) is_server_midnight = true;
			
			// do any events need to run this minute?
			// { "type": "schedule", "enabled": true, "years": [2023], "months": [3, 4, 5], "days": [1, 15], "weekdays": [1, 2, 3, 4, 5], "hours": [6, 7, 8, 9, 10], "minutes": [15, 45] }
			opts.events.forEach( function(event) {
				var scheduled = false;
				var extras = {};
				
				// reset stats at server midnight (simulated)
				if (is_server_midnight) event.stats = {};
				
				event.schedules.forEach( function(trigger) {
					if ((trigger.type == 'single') && (trigger.epoch == opts.epoch)) {
						scheduled = 'single';
						return;
					}
					if (trigger.type == 'interval') {
						var hits = interval_hits_per_minute(trigger, opts.epoch);
						if (hits.length) {
							scheduled = 'interval';
							extras.seconds = hits;
							return;
						}
					}
					
					if (trigger.type != 'schedule') return; // sanity
					var tz = trigger.timezone || app.config.tz;
					var dargs = tzargs[tz];
					
					if (trigger.years && trigger.years.length && !trigger.years.includes(dargs.year)) return;
					if (trigger.months && trigger.months.length && !trigger.months.includes(dargs.month)) return;
					if (trigger.days && trigger.days.length && !trigger.days.includes(dargs.day) && !trigger.days.includes(dargs.rday)) return;
					if (trigger.weekdays && trigger.weekdays.length && !trigger.weekdays.includes(dargs.weekday)) return;
					if (trigger.hours && trigger.hours.length && !trigger.hours.includes(dargs.hour)) return;
					if (trigger.minutes && trigger.minutes.length && !trigger.minutes.includes(dargs.minute)) return;
					
					scheduled = 'schedule';
				} ); // foreach schedule
				
				if (!scheduled) return;
				
				// check ranges
				// (both start/end dates are INCLUSIVE)
				event.ranges.forEach( function(trigger) {
					switch (trigger.type) {
						case 'range':
							if (trigger.start && (opts.epoch < trigger.start)) scheduled = false;
							else if (trigger.end && (opts.epoch > trigger.end)) scheduled = false;
						break;
						
						case 'blackout':
							if ((opts.epoch >= trigger.start) && (opts.epoch <= trigger.end)) scheduled = false;
						break;
					}
				} );
				
				if (!scheduled) return;
				
				// check day limits
				event.day_limits.forEach( function(limit) {
					var count = event.stats[ 'job_' + limit.condition ] || 0;
					if (limit.amount && (count >= limit.amount)) scheduled = false;
				} );
				
				if (!scheduled) return;
				
				// check every nth
				if (event.nth_trigger) {
					var nth_counter = (event.state.nth || 0) - 1;
					if (nth_counter <= 0) nth_counter = event.nth_trigger.every;
					else scheduled = false;
					event.state.nth = nth_counter;
				}
				
				if (!scheduled) return;
				
				// add plugin modifier if applicable
				if (event.plugin_trigger) extras.plugin = event.plugin_trigger.plugin_id;
				
				// add invisible flag if applicable
				if (event.invisible) extras.invisible = true;
				
				// add job!
				if (!opts.first || !event.count) {
					opts.jobs.push({ event: event.id, epoch: opts.epoch, type: scheduled, ...extras });
				}
				
				// keep track of job count per event
				event.count++;
				
				// simulate event stat increments (used by day_limits)
				event.stats.job_start = (event.stats.job_start || 0) + 1;
				event.stats.job_complete = (event.stats.job_complete || 0) + 1;
				event.stats.job_success = (event.stats.job_success || 0) + 1;
			} ); // foreach event
			
			opts.epoch += 60; // skip to next minute
		}
		while ((performance.now() - pstart < opts.burn) && (opts.epoch <= opts.end));
		
		if ((opts.epoch > opts.end) || (opts.jobs.length >= opts.max)) {
			// all done, reached target epoch (inclusive)
			if (opts.jobs.length > opts.max) opts.jobs.splice( opts.max );
			
			// in first mode, copy all counts to initial jobs
			if (opts.first) opts.events.filter( event => !!event.count ).forEach( event => {
				var job = find_object( opts.jobs, { event: event.id } );
				if (job) job.count = event.count;
			} );
			
			delete this.currentPrediction;
			return opts.callback(opts.jobs);
		}
		else {
			// not done, optionally call progress handler
			if (opts.progress) opts.progress( (opts.epoch - opts.start) / opts.duration, opts.jobs );
			
			// schedule next chunk after a frame of sleep
			setTimeout( function() { self.predictNextChunk(); }, 1 );
		}
	}
	
	// Chart Utils
	
	createChart(opts) {
		// Use the same date and time preferences as the rest of the UI.
		var date_opts = app.getDateOptions();
		opts.locale = date_opts.locale;
		opts.timeZone = date_opts.timeZone;
		opts.numberingSystem = date_opts.numberingSystem;
		opts.hourCycle = date_opts.hourCycle || null;
		opts.formatBytes = (bytes, precision) => format_display_bytes(bytes, precision, true);
		opts.reducedMotion = true; // app.reducedMotion();
		return new Chart( Object.assign({ dirty: true }, config.ui.chart_defaults, config.chart_defaults, opts) );
	}
	
	setupChartHover(key) {
		// setup chart hover overlay system, with custom actions
		var self = this;
		var chart = this.charts[key];
		var max_zoom = 300; // 5 minutes
		
		chart.on('mouseover', function(event) {
			var menu_html = '';
			var zoom_html = '';
			
			if (chart._allow_flatten) {
				menu_html = '<div class="chart_icon ci_fl" title="' + encode_attrib_entities(config.ui.tooltips.change_graph_type) + '"><i class="mdi mdi-cog"></i><select onChange="$P().setChartFlattenMode(\'' + key + '\',this)">' + render_menu_options(config.ui.menus.chart_flatten_menu, app.getPref('charts.' + key)) + '</select></div>';
			}
			
			if (chart._allow_zoom) {
				zoom_html = '<div class="chart_icon ci_zo ' + (self.chartZoom ? 'selected' : '') + '" title="' + encode_attrib_entities(config.ui.tooltips.disable_zoom_mode) + '" onClick="$P().chartDisableZoom(\'' + key + '\',this)"><i class="mdi mdi-magnify"></i></div>';
				$('.pxc_tt_overlay').css('cursor', 'zoom-in');
			}
			
			$('.pxc_tt_overlay').html(
				'<div class="chart_toolbar ct_' + key + '">' + menu_html + 
					'<div class="chart_icon ci_di" title="' + encode_attrib_entities(config.ui.tooltips.download_image) + '" onClick="$P().chartDownload(\'' + key + '\')"><i class="mdi mdi-cloud-download-outline"></i></div>' + 
					'<div class="chart_icon ci_cl" title="' + encode_attrib_entities(config.ui.tooltips.copy_image_link) + '" onClick="$P().chartCopyLink(\'' + key + '\',this,event)"><i class="mdi mdi-clipboard-pulse-outline"></i></div>' + zoom_html + 
				'</div>' 
			);
		}); // mouseover
		
		chart.on('mousedown', function(event) {
			// only process click if inside canvas area (if tooltip is present)
			if (!chart.tooltip || !chart._allow_zoom) return;
			
			// get current data limits (also affected by prev zooms)
			var limits = chart.dataLimits;
			
			// abort if zoomed in too far
			if (limits.width <= max_zoom) return;
			
			// setup state if first zoom
			if (!self.chartZoom) {
				self.chartZoom = {
					orig_limits: Object.assign({}, chart.dataLimits),
					orig_zoom: chart.zoom ? Object.assign({}, chart.zoom) : null,
					charts: Object.values(self.charts).filter( function(chart) { return !!chart._allow_zoom; } )
				};
				self.chartZoom.charts.forEach( function(chart) { chart.clip = true; } );
				$('.pxc_tt_overlay .chart_icon.ci_zo').addClass('selected');
			}
			
			if (self.chartZoom.animation) {
				// zoom animation already in progress
				if (self.chartZoom.animation.final) return; // do not interrupt final animation
				cancelAnimationFrame( self.chartZoom.animation.raf ); // takeover
			}
			
			// setup zoom animation
			var anim = self.chartZoom.animation = {
				start: performance.now(),
				duration: app.reducedMotion() ? 1 : 400,
				
				xMinCurrent: limits.xMin,
				xMaxCurrent: limits.xMax
			};
			
			// center new zoom area around mouse cursor (tooltip epoch)
			var amt = Math.floor(limits.width / 4);
			if (event.altKey) amt = Math.floor(limits.width * 2); // zoom out
			
			anim.xMinTarget = chart.tooltip.epoch - amt;
			anim.xMaxTarget = chart.tooltip.epoch + amt;
			
			// constrain
			if (anim.xMinTarget < self.chartZoom.orig_limits.xMin) anim.xMinTarget = self.chartZoom.orig_limits.xMin;
			if (anim.xMaxTarget > self.chartZoom.orig_limits.xMax) anim.xMaxTarget = self.chartZoom.orig_limits.xMax;
			
			// if we're going to end up all zoomed out, set final flag
			if ((anim.xMinTarget == self.chartZoom.orig_limits.xMin) && (anim.xMaxTarget == self.chartZoom.orig_limits.xMax)) {
				anim.final = true;
			}
			
			// start ze frame ticker
			anim.raf = requestAnimationFrame( self.animateChartZoom.bind(self) );
		});
	}
	
	animateChartZoom() {
		// render frame of chart zoom animation, schedule next frame
		if (!this.active || !this.charts || !this.chartZoom || !this.chartZoom.animation) return; // sanity
		
		var self = this;
		var anim = this.chartZoom.animation;
		var now = performance.now();
		
		var progress = Math.min(1.0, (now - anim.start) / anim.duration ); // linear
		var eased = progress * progress * (3 - 2 * progress); // ease-in-out
		
		var xmin = anim.xMinCurrent + ((anim.xMinTarget - anim.xMinCurrent) * eased);
		var xmax = anim.xMaxCurrent + ((anim.xMaxTarget - anim.xMaxCurrent) * eased);
		
		this.chartZoom.charts.forEach( function(chart) {
			if (!chart.zoom) chart.zoom = {};
			chart.zoom.xMin = xmin;
			chart.zoom.xMax = xmax;
			chart.dirty = true;
		} );
		
		ChartManager.check();
		
		if (progress < 1.0) {
			// more frames still needed
			anim.raf = requestAnimationFrame( this.animateChartZoom.bind(this) );
		}
		else {
			// done, cleanup
			delete this.chartZoom.animation;
			
			if (anim.final) {
				// disable zoom mode as well
				this.chartZoom.charts.forEach( function(chart) { 
					chart.zoom = self.chartZoom.orig_zoom ? Object.assign({}, self.chartZoom.orig_zoom) : null;
					chart.clip = false;
					chart.dirty = true;
				} );
				$('.pxc_tt_overlay .chart_icon.ci_zo').removeClass('selected');
				delete this.chartZoom;
			}
		}
	}
	
	chartDisableZoom(key, elem) {
		// disable zoom mode, from user click
		var chart = this.charts[key];
		var $elem = $(elem);
		
		if (!this.chartZoom) return; // sanity
		if (this.chartZoom.animation) return; // zoom animation already in progress
		
		// setup final zoom-out animation
		var anim = this.chartZoom.animation = {
			start: performance.now(),
			duration: app.reducedMotion() ? 1 : 400,
			
			xMinCurrent: chart.dataLimits.xMin,
			xMaxCurrent: chart.dataLimits.xMax,
			
			xMinTarget: this.chartZoom.orig_limits.xMin,
			xMaxTarget: this.chartZoom.orig_limits.xMax,
			
			final: true // cleanup when animation completes
		};
		
		// if we're already really close, just skip animation
		if ((Math.abs(anim.xMinTarget - anim.xMinCurrent) < 1.0) && (Math.abs(anim.xMaxTarget - anim.xMaxCurrent) < 1.0)) anim.duration = 1;
		
		// start ze frame ticker
		anim.raf = requestAnimationFrame( this.animateChartZoom.bind(this) );
		
		// immediate user feedback (cosmetic)
		$('.pxc_tt_overlay .chart_icon.ci_zo').removeClass('selected');
	}
	
	setupCustomHeadroom(id) {
		// add custom function for smoothly animating headroom (yMax)
		var chart = this.charts[id];
		if (!chart) return;
		
		if (app.reducedMotion()) return;
		
		var yMaxTarget = false;
		var yMaxCurrent = false;
		
		chart.customHeadroom = function() {
			// called during draw cycle, just after calculating limits
			var limits = chart.dataLimits;
			if (yMaxTarget === false) { yMaxTarget = yMaxCurrent = limits.yMax; return; }
			
			yMaxTarget = limits.yMax;
			yMaxCurrent = yMaxCurrent + ((yMaxTarget - yMaxCurrent) / 8);
			if (Math.abs(yMaxTarget - yMaxCurrent) < 1.0) yMaxCurrent = yMaxTarget;
			
			limits.yMax = Math.floor( yMaxCurrent );
		};
	}
	
	updateChartFlatten(id) {
		// update flatten settings on chart, based on user prefs
		var chart = this.charts[id];
		if (!chart) return;
		
		var flatten_mode = app.getPref('charts.' + id);
		if (flatten_mode) {
			var menu_item = find_object( config.ui.menus.chart_flatten_menu, { id: flatten_mode } );
			chart.flatten = {
				type: flatten_mode,
				tooltipTitle: menu_item.title,
				prefixTitle: menu_item.title,
				color: chart.colors[ chart._idx % chart.colors.length ]
			};
		}
		else {
			chart.flatten = null;
		}
	}
	
	setChartFlattenMode(id, elem) {
		// set new chart flatten mode based on menu selection
		var chart = this.charts[id];
		var mode = elem.value;
		
		if (mode) app.setPref('charts.' + id, mode);
		else app.deletePref('charts.' + id);
		
		this.updateChartFlatten(id);
		chart.update();
	}
	
	chartDownload(key) {
		// download chart image with custom filename
		// (this all happens client-side)
		var chart = this.charts[key];
		var filename = '';
		
		// possibly customize filename for current page
		if (this.job) filename = 'xyops-job-' + this.job.id + '-' + get_unique_id(8) + '-' + key + '.png';
		else if (this.server) filename = 'xyops-server-' + this.server.id + '-' + get_unique_id(8) + '-' + key + '.png';
		else if (this.snapshot) filename = 'xyops-snapshot-' + this.snapshot.id + '-' + get_unique_id(8) + '-' + key + '.png';
		else if (this.event) filename = 'xyops-event-' + this.event.id + '-' + get_unique_id(8) + '-' + key + '.png';
		else filename = 'xyops-' + get_unique_id(8) + '-' + key + '.png';
		
		chart.download({
			filename: filename,
			format: 'png', 
			quality: 1.0, 
			width: 1024, 
			height: 512, 
			density: 1
		});
	}
	
	chartCopyLink(key, elem, event) {
		// upload image to server and copy link to it
		var chart = this.charts[key];
		var $elem = $(elem);
		
		// hold opt/alt to copy json instead
		if (event.altKey) return this.chartCopyJSON(key, elem);
		
		// generate unique ID client-side and "predict" the URL
		// so we can copy it to the clipboard in the click thread
		var filename = '';
		
		// possibly customize filename for current page
		if (this.job) filename = 'job-' + this.job.id + '-' + get_unique_id(16) + '-' + key + '.png';
		else if (this.server) filename = 'server-' + this.server.id + '-' + get_unique_id(16) + '-' + key + '.png';
		else if (this.snapshot) filename = 'snapshot-' + this.snapshot.id + '-' + get_unique_id(16) + '-' + key + '.png';
		else if (this.event) filename = 'event-' + this.event.id + '-' + get_unique_id(16) + '-' + key + '.png';
		else filename = '' + get_unique_id(16) + '-' + key + '.png';
		
		var clip_url = location.origin + '/files/user/' + app.username + '/' + filename;
		copyToClipboard(clip_url);
		
		// show intermediate progress in icon
		$elem.find('i').removeClass().addClass('mdi mdi-clipboard-arrow-up-outline');
		
		var opts = {
			type: 'blob', 
			format: 'png', 
			quality: 1.0, 
			width: 1024, 
			height: 512, 
			density: 1
		};
		chart.snapshot(opts, function(blob) {
			// next, upload our blob
			var form = new FormData();
			form.append( 'file1', blob, filename );
			
			app.api.upload('app/upload_files', form, function(resp) {
				// file uploaded successfully!  show check in icon
				$elem.find('i').removeClass().addClass('mdi mdi-clipboard-check-outline success');
			});
		}); // snapshot
	}
	
	chartCopyJSON(key, elem) {
		// copy chart JSON to clipboard
		var chart = this.charts[key];
		var $elem = $(elem);
		var json = JSON.stringify( { title: chart.title, layers: chart.flatten ? [chart.flatten] : chart.layers } );
		copyToClipboard(json);
		$elem.find('i').removeClass().addClass('mdi mdi-clipboard-check-outline success');
	}
	
	getQuickMonChartData(rows, id) {
		// format quickmon data to be compat with pixl-chart
		var data = [];
		rows.forEach( function(row) {
			data.push({ x: row.date, y: row[id] || 0 });
		} );
		return data;
	}
	
	getMonitorChartData(rows, def) {
		// format monitor timeline data to be compat with pixl-chart
		var id = def.id;
		var data = [];
		
		rows.forEach( function(row) {
			if (row.date && row.totals) {
				var item = { x: row.date, y: (row.totals[id] || 0) / (row.count || 1) };
				if (row.alerts) {
					// check for alert overlays
					for (var alert_id in row.alerts) {
						var alert_def = find_object( app.alerts, { id: alert_id } );
						if (alert_def && alert_def.monitor_id && (alert_def.monitor_id == id)) {
							item.label = { "text": config.ui.labels.alert, "color": "red", "tooltip": true };
						}
					}
				} // row.alerts
				data.push(item);
			}
		} );
		
		// for delta monitors: drop last sample if it has a lower count than the previous
		// (partial counts will not avg properly for deltas)
		if (def.delta && (rows.length > 1)) {
			var last_row = rows[ rows.length - 1 ];
			var last_row_2 = rows[ rows.length - 2 ];
			if (last_row.count < last_row_2.count) data.pop();
		}
		
		return data;
	}
	
	// Event/Job Plugin Parameters
	
	renderPluginParams(sel) {
		// show summary of plugin param values in event
		var self = this;
		var item = this.job || this.event;
		var params = item.params || {};
		var plugin = find_object( app.plugins, { id: item.plugin } );
		var html = '';
		
		if (!plugin || !plugin.params.length) {
			this.div.find(sel).hide();
			return;
		}
		
		html += '<div class="summary_grid">' + this.getParamSummaryGrid(plugin.params, params) + '</div>';
		
		this.div.find(sel).show();
		this.div.find( sel + ' > .box_title > span').html( plugin.title + " Parameters" );
		this.div.find( sel + ' > .box_content').html( html );
	}
	
	getParamSummaryGrid(fields, params) {
		// get HTML for a summary grid containing param previews
		// (for plugin params or event params)
		var self = this;
		var html = '';
		var none = '<span>' + config.ui.labels.none_parens + '</span>';
		
		fields.forEach( function(param, idx) {
			var elem_value = (param.id in params) ? params[param.id] : param.value;
			if (typeof(elem_value) == 'undefined') elem_value = '';
			var elem_icon = config.ui.control_type_icons[param.type];
			var after = '';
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
					if (param.id in params) {
						if (param.variant) {
							var variant_def = find_object( config.ui.text_field_variants, { id: param.variant } );
							if (variant_def) elem_icon = variant_def.icon;
							if ((param.variant == 'number') && (elem_value === null)) elem_value = config.ui.labels.none_parens;
						}
						if (param.variant === 'password') {
							html += '<i class="link mdi mdi-' + elem_icon + '" onClick="$P().copyPluginParamValue(this)" title="' + encode_attrib_entities(config.ui.tooltips.copy_to_clipboard) + '">&nbsp;</i>';
							html += '<button class="link" onClick="$P().viewPluginParamValue(this)">' + config.ui.links.click_to_view + '</button>';
							html += '<span class="data_value" style="display:none" data-title="' + encode_attrib_entities(param.title) + '">' + encode_entities(elem_value) + '</span>';
						}
						else {
							html += '<i class="link mdi mdi-' + elem_icon + '" onClick="$P().copyPluginParamValue(this)" title="' + encode_attrib_entities(config.ui.tooltips.copy_to_clipboard) + '">&nbsp;</i>';
							html += '<span class="data_value">' + encode_entities(elem_value) + '</span>';
						}
					}
					else html += none;
				break;
				
				case 'textarea':
				case 'code':
					if (param.id in params) {
						html += '<i class="link mdi mdi-' + elem_icon + '" onClick="$P().copyPluginParamValue(this)" title="' + encode_attrib_entities(config.ui.tooltips.copy_to_clipboard) + '">&nbsp;</i>';
						html += '<button class="link" onClick="$P().viewPluginParamValue(this)">' + config.ui.links.click_to_view + '</button>';
						html += '<span class="data_value" style="display:none" data-title="' + encode_attrib_entities(param.title) + '">' + encode_entities(elem_value) + '</span>';
					}
					else html += none;
				break;
				
				case 'json':
					html += '<i class="link mdi mdi-' + elem_icon + '" onClick="$P().copyPluginParamValue(this)" title="' + encode_attrib_entities(config.ui.tooltips.copy_to_clipboard) + '">&nbsp;</i>';
					html += '<button class="link" onClick="$P().viewPluginParamValue(this)">' + config.ui.links.click_to_view + '</button>';
					html += '<span class="data_value" style="display:none" data-title="' + encode_attrib_entities(param.title) + '">' + encode_entities(JSON.stringify(elem_value, null, "\t")) + '</span>';
				break;
				
				case 'checkbox':
					elem_icon = elem_value ? 'checkbox-marked-outline' : 'checkbox-blank-outline';
					html += '<i class="mdi mdi-' + elem_icon + '">&nbsp;</i>';
					html += elem_value ? config.ui.labels.yes : config.ui.labels.no;
				break;
				
				case 'select':
					html += '<i class="link mdi mdi-' + elem_icon + '" onClick="$P().copyPluginParamValue(this)" title="' + encode_attrib_entities(config.ui.tooltips.copy_to_clipboard) + '">&nbsp;</i>';
					html += '<span class="data_value">' + (encode_entities(str_value(elem_value)) || config.ui.labels.none_parens) + '</span>';
				break;
				
				case 'bucket':
					if (elem_value.toString().length) {
						html += '<i class="link mdi mdi-' + elem_icon + '" onClick="$P().copyPluginParamValue(this)" title="' + encode_attrib_entities(config.ui.tooltips.copy_to_clipboard) + '">&nbsp;</i>';
						html += '<span class="data_value">' + (encode_entities(str_value(elem_value)) || config.ui.labels.none_parens) + '</span>';
					}
					else html += self.getNiceBucket(param.bucket_id);
				break;
				
				case 'system':
					html += '<i class="link mdi mdi-' + elem_icon + '" onClick="$P().copyPluginParamValue(this)" title="' + encode_attrib_entities(config.ui.tooltips.copy_to_clipboard) + '">&nbsp;</i>';
					html += '<span class="data_value">' + (encode_entities(str_value(elem_value)) || config.ui.labels.none_parens) + '</span>';
				break;
				
				case 'toolset':
					if (!param.data) param.data = {};
					if (!param.data.tools) param.data.tools = [];
					var tool = find_object( param.data.tools, { id: elem_value } );
					if (tool) {
						html += `<i class="mdi mdi-${elem_icon}">&nbsp;</i><span class="data_value">${strip_html(tool.title)}</span>`;
						if (tool.fields) after = self.getParamSummaryGrid(tool.fields, params);
					}
				break;
			} // switch type
			
			html += '</div>'; // info_value
			html += '</div>'; // grid unit
			html += after;
		} ); // foreach param
		
		return html;
	}
	
	copyPluginParamValue(elem) {
		// copy specific plugin param value to the clipboard
		var $elem = $(elem);
		var $info_value = $elem.closest('div.info_value');
		var $data_value = $info_value.find('span.data_value');
		
		copyToClipboard( $data_value.text() );
		
		app.showMessage('info', 'parameter_value_copied');
	}
	
	viewPluginParamValue(elem) {
		// popup dialog to show multi-line text box param value
		var $elem = $(elem);
		var $info_value = $elem.closest('div.info_value');
		var $data_value = $info_value.find('span.data_value');
		var text = $data_value.text();
		var formats = null;
		
		// if text is single line, and is not obviously json, prevent auto-detect on format
		if (!text.trim().match(/\n/) && !text.match(/^\s*\{[\S\s]+\}\s*$/)) formats = ['text'];
		
		this.viewCodeAuto( $data_value.data('title'), text, formats );
	}
	
	viewCodeAuto(title, data, formats) {
		// popup dialog to show pretty-printed code (auto-detect)
		var self = this;
		var value = this._temp_code = ((typeof(data) == 'string') ? data : JSON.stringify(data, null, "\t"));
		var html = '';
		
		html += '<div class="code_viewer scroll_shadows">';
		html += '<pre><code class="hljs">' + app.highlightAuto(value, formats) + '</code></pre>';
		html += '</div>';
		
		var buttons_html = "";
		buttons_html += '<div class="button" title="' + encode_attrib_entities(config.ui.tooltips.copy_to_clipboard) + '" onClick="$P().copyCodeToClipboard()"><i class="mdi mdi-clipboard-text-outline">&nbsp;</i>' + config.ui.buttons.copy_to_clipboard + '</div>';
		buttons_html += '<div class="button primary" onClick="CodeEditor.hide()"><i class="mdi mdi-close-circle-outline">&nbsp;</i>' + config.ui.buttons.close + '</div>';
		
		CodeEditor.showSimpleDialog(title, html, buttons_html);
		
		CodeEditor.onHide = function() {
			delete self._temp_code;
		};
	}
	
	viewMarkdownAuto(title, text, btn, restricted = false) {
		// popup dialog to show pretty-printed markdown
		// User-authored previews can opt into escaping embedded HTML and filtering URLs.
		var self = this;
		this._temp_code = text;
		var html = '';
		
		html += '<div class="code_viewer scroll_shadows">';
		html += '<div class="markdown-body">';
		
		html += restricted ? renderMarkdownText(text) : marked.parse(text, config.ui.marked_config);
		
		html += '</div>'; // markdown-body
		html += '</div>'; // code_viewer
		
		var buttons_html = "";
		if (btn) buttons_html += btn;
		else buttons_html += '<div class="button" title="' + encode_attrib_entities(config.ui.tooltips.copy_to_clipboard) + '" onClick="$P().copyMarkdownToClipboard()"><i class="mdi mdi-clipboard-text-outline">&nbsp;</i>' + config.ui.buttons.copy_to_clipboard + '</div>';
		buttons_html += '<div class="button primary" onClick="CodeEditor.hide()"><i class="mdi mdi-close-circle-outline">&nbsp;</i>' + config.ui.buttons.close + '</div>';
		
		CodeEditor.showSimpleDialog(title, html, buttons_html);
		
		CodeEditor.onHide = function() {
			delete self._temp_code;
		};
		
		this.highlightCodeBlocks('#ceditor .markdown-body');
		this.expandInlineImages('#ceditor .markdown-body');
	}
	
	copyMarkdownToClipboard() {
		// copy markdown code from dialog to clipboard
		if (this._temp_code) {
			// Clipboard text is not HTML; retain code samples and angle brackets.
			copyToClipboard(this._temp_code);
			app.showMessage('info', 'markdown_copied');
		}
	}
	
	copyCodeToClipboard() {
		// copy code currently being displayed in dialog to clipboard
		if (this._temp_code) {
			copyToClipboard(this._temp_code);
			app.showMessage('info', 'data_copied');
		}
		else if (this.editor) {
			copyToClipboard(this.editor.getValue());
			app.showMessage('info', 'data_copied');
		}
	}
	
	highlightCodeBlocks(elem) {
		// highlight code blocks inside markdown doc
		var self = this;
		if (!elem) elem = this.div;
		else if (typeof(elem) == 'string') elem = $(elem);
		
		elem.find('pre code').each( function() {
			if (this.innerText.match(/^\s*\{[\S\s]+\}\s*$/)) this.classList.add('language-json');
			if (this.classList.length) hljs.highlightElement(this);
		});
	}
	
	getDiffHTML(old_obj, new_obj, verbose) {
		// get HTML for diff
		var old_text = (typeof(old_obj) == 'object') ? stablePrettyStringify( old_obj || {} ) : String(old_obj);
		var new_text = (typeof(new_obj) == 'object') ? stablePrettyStringify( new_obj || {} ) : String(new_obj);
		var changes = Diff.diffLines( old_text, new_text );
		var html = '';
		
		if (find_objects( changes, { added: true } ).length || find_objects( changes, { removed: true } ).length) {
			// we have changes
			changes.forEach( function(change) {
				var lines = [];
				var class_name = '';
				
				if (change.removed) {
					lines = change.value.trimRight().split(/\n/);
					class_name = 'diff_removed';
				}
				else if (change.added) {
					lines = change.value.trimRight().split(/\n/);
					class_name = 'diff_added';
				}
				else {
					lines = change.value.replace(/\n$/, '').split(/\n/);
					if ((lines.length > 2) && !verbose) {
						var top = lines.shift();
						var bottom = lines.pop();
						lines = [ top, "...", bottom ];
					}
					class_name = 'diff_same';
				}
				
				lines.forEach( function(line) {
					html += '<div class="' + class_name + '">' + encode_entities(line) + '</div>';
				} );
			}); // foreach change
		}
		else {
			// no changes
			return false;
		}
		
		return html;
	}
	
	setupEditor(mode = null) {
		// codemirror go!
		var self = this;
		var elem = document.getElementById("fe_editor");
		var auto_mode = !mode;
		
		$(elem).closest('div').attr('aria-label', config.ui.labels.code_editor);
		
		if (!mode && elem.value.length) {
			mode = app.detectCodemirrorMode(elem.value) || null;
			Debug.trace('debug', "Detected initial language: " + mode);
		}
		
		this.editor = CodeMirror.fromTextArea(elem, merge_objects( config.editor_defaults, {
			mode: { name: 'mustache', backdrop: mode },
			theme: app.getCodemirrorTheme(),
			viewportMargin: Infinity,
			
			extraKeys: {
				'Esc': function() { app.focusNext(); }
			}
		}));
		
		this.editor.on('blur', function(cm) {
			const cursor = cm.getCursor('head');
			cm.setSelection(cursor, cursor);
		});
		
		if (auto_mode) this.setupEditorAutoDetect();
		
		// required for auto-sizing to fit width
		setTimeout( function() { self.handleEditorResize(); }, 100 );
		setTimeout( function() { self.handleEditorResize(); }, 200 );
		setTimeout( function() { self.handleEditorResize(); }, 300 );
		setTimeout( function() { self.handleEditorResize(); }, 400 );
		setTimeout( function() { self.handleEditorResize(); }, 500 );
	}
	
	setupEditorAutoDetect() {
		// setup change/paste listeners to sniff for content format
		var self = this;
		
		this.editor.on('change', debounce(function() {
			// debounce to 1000ms as to not cause high CPU while typing
			// also, do not auto-detect beyond 1K of text, for same reason
			var value = self.editor.getValue();
			if (value.length < 4096) {
				var old_mode = self.editor.getOption('mode');
				if (old_mode.backdrop) old_mode = old_mode.backdrop;
				var mode = app.detectCodemirrorMode(value) || null;
				
				if (mode != old_mode) {
					Debug.trace('debug', "Detected language: " + mode);
					self.editor.setOption('mode', { name: 'mustache', backdrop: mode });
					self.editor.refresh();
				}
			}
		}, 1000));
		
		this.editor.on('paste', function() {
			// delay 1ms so we can get the full editor content
			setTimeout( function() { 
				var value = self.editor.getValue();
				var old_mode = self.editor.getOption('mode');
				if (old_mode.backdrop) old_mode = old_mode.backdrop;
				var mode = app.detectCodemirrorMode(value) || null;
				
				if (mode != old_mode) {
					Debug.trace('debug', "Detected language: " + mode);
					self.editor.setOption('mode', { name: 'mustache', backdrop: mode });
					self.editor.refresh();
				}
			}, 1 );
		});
	}
	
	handleEditorResize() {
		// fix ze codemirrorz
		if (this.editor) {
			this.div.find('.CodeMirror').css('width', '' + this.div.find('div.fr_content').first().width() + 'px' );
			this.editor.refresh();
		}
	}
	
	handleEditorThemeChange(theme) {
		if (this.editor) {
			this.editor.setOption( 'theme', app.cmThemeMap[theme] );
		}
	}
	
	killEditor() {
		// shutdown codemirror safely
		if (this.editor) {
			this.editor.setOption("mode", 'text');
			this.editor.toTextArea();
			delete this.editor;
		}
	}
	
	editorSurroundText(chars) {
		// surround selection with chars, or remove them
		var editor = this.editor;
		editor.focus();
		
		var last_line_idx = editor.lastLine();
		var last_line_str = editor.getLine( last_line_idx );
		
		var doc_start = { line: 0, ch: 0 };
		var doc_end = { line: last_line_idx, ch: last_line_str.length };
		
		var sel_start = editor.getCursor('from');
		var sel_end = editor.getCursor('to');
		
		if (sel_start.line != sel_end.line) return; // sanity
		
		var before = editor.getRange( doc_start, sel_start );
		var selection = editor.getRange( sel_start, sel_end );
		var after = editor.getRange( sel_end, doc_end );
		
		var endsWith = new RegExp( escape_regexp(chars) + '$' );
		var startsWith = new RegExp( '^' + escape_regexp(chars) );
		
		if (before.match(endsWith) && after.match(startsWith)) {
			// remove chars
			sel_start.ch -= chars.length;
			sel_end.ch += chars.length;
			if (sel_start.ch < 0) sel_start.ch = 0; // sanity
			
			editor.replaceRange( selection, sel_start, sel_end );
			
			sel_end.ch -= (chars.length * 2);
			editor.setSelection( sel_start, sel_end );
		}
		else {
			// add chars
			selection = chars + selection + chars;
			editor.replaceRange( selection, sel_start, sel_end );
			
			sel_start.ch += chars.length;
			sel_end.ch += chars.length;
			editor.setSelection( sel_start, sel_end );
		}
	}
	
	editorInsertBlockElem(text) {
		// insert block level element, like # or - or >
		var editor = this.editor;
		editor.focus();
		
		var last_line_idx = editor.lastLine();
		var last_line_str = editor.getLine( last_line_idx );
		
		var doc_start = { line: 0, ch: 0 };
		var doc_end = { line: last_line_idx, ch: last_line_str.length };
		
		var sel_start = editor.getCursor('from');
		var sel_end = editor.getCursor('to');
		
		if (sel_start.line != sel_end.line) return; // sanity
		
		var before = editor.getRange( doc_start, sel_start );
		var selection = editor.getRange( sel_start, sel_end );
		var after = editor.getRange( sel_end, doc_end );
		
		if (!before.match(/\n\n$/)) {
			if (before.match(/\n$/)) text = "\n" + text;
			else if (before.length) text = "\n\n" + text;
		}
		
		var ins_after = '';
		if (!after.match(/^\n\n/)) {
			if (after.match(/^\n/)) ins_after += "\n";
			else if (after.length) ins_after += "\n\n";
			else ins_after += "\n";
		}
		
		editor.replaceRange( text + selection, sel_start, sel_end );
		
		if (ins_after) {
			var sel_new = editor.getCursor('from');
			editor.replaceRange( ins_after, sel_new );
			editor.setCursor( sel_new );
		}
	}
	
	editToggleBold() {
		this.editorSurroundText('**');
	}
	
	editToggleItalic() {
		this.editorSurroundText('*');
	}
	
	editToggleStrike() {
		this.editorSurroundText('~~');
	}
	
	editToggleCode() {
		this.editorSurroundText('`');
	}
	
	editInsertHeader(level) {
		var prefix = '';
		for (var idx = 0; idx < level; idx++) prefix += '#';
		this.editorInsertBlockElem(prefix + ' ');
	}
	
	editInsertList() {
		this.editorInsertBlockElem('- ');
	}
	
	editInsertNumList() {
		this.editorInsertBlockElem('1. ');
	}
	
	editInsertQuote() {
		this.editorInsertBlockElem('> ');
	}
	
	getEditToolbar() {
		// return HTML for editor toolbar buttons
		var html = '';
		
		html += '<div class="editor_toolbar">';
			for (var level = 1; level <= 4; level++) {
				var title = substitute(config.ui.tooltips.editor.header, { level });
				html += `<button class="editor_toolbar_button" title="${encode_attrib_entities(title)}" onClick="$P().editInsertHeader(${level})"><i class="mdi mdi-format-header-${level}"></i></button>`;
			}
			
			html += '<div class="editor_toolbar_divider"></div>';
			
			html += '<button class="editor_toolbar_button" title="' + encode_attrib_entities(config.ui.tooltips.editor.bold) + '" onClick="$P().editToggleBold()"><i class="mdi mdi-format-bold"></i></button>';
			html += '<button class="editor_toolbar_button" title="' + encode_attrib_entities(config.ui.tooltips.editor.italic) + '" onClick="$P().editToggleItalic()"><i class="mdi mdi-format-italic"></i></button>';
			html += '<button class="editor_toolbar_button" title="' + encode_attrib_entities(config.ui.tooltips.editor.strikethrough) + '" onClick="$P().editToggleStrike()"><i class="mdi mdi-format-strikethrough"></i></button>';
			html += '<button class="editor_toolbar_button" title="' + encode_attrib_entities(config.ui.tooltips.editor.code) + '" onClick="$P().editToggleCode()"><i class="mdi mdi-code-braces"></i></button>';
			
			html += '<div class="editor_toolbar_divider"></div>';
			
			html += '<button class="editor_toolbar_button" title="' + encode_attrib_entities(config.ui.tooltips.editor.insert_bullet_list) + '" onClick="$P().editInsertList()"><i class="mdi mdi-format-list-bulleted-square"></i></button>';
			html += '<button class="editor_toolbar_button" title="' + encode_attrib_entities(config.ui.tooltips.editor.insert_numbered_list) + '" onClick="$P().editInsertNumList()"><i class="mdi mdi-format-list-numbered"></i></button>';
			html += '<button class="editor_toolbar_button" title="' + encode_attrib_entities(config.ui.tooltips.editor.insert_blockquote) + '" onClick="$P().editInsertQuote()"><i class="mdi mdi-format-quote-open"></i></button>';
			
			// html += '<button class="editor_toolbar_button" title="Upload Files..." onClick="$P().editUploadFiles()"><i class="mdi mdi-cloud-upload-outline"></i></button>';
			
			// html += '<div class="editor_toolbar_divider"></div>';
			
			// html += '<button class="editor_toolbar_button" id="btn_show_preview" title="Show Preview" onClick="$P().editShowPreview()"><i class="mdi mdi-file-find-outline"></i></button>';
			
			html += '<div class="clear"></div>';
		html += '</div>';
		
		return html;
	}
	
	editCodeAuto(opts) {
		// show dialog with codemirror for editing code (auto-highlight)
		var self = this;
		var { title, code, format, callback } = opts;
		
		var html = '';
		var is_maxed = app.getPref('code_editor_max');
		
		var old_editor = this.editor || null;
		delete this.editor;
		
		// start with a "fake" codemirror element so the dialog can auto-size itself
		html += '<div id="fe_dialog_editor" aria-label="' + encode_attrib_entities(config.ui.labels.code_editor) + '">';
			if (format == 'gfm') html += this.getEditToolbar();
			html += '<div class="CodeMirror ' + (is_maxed ? 'maximize' : '') + '"></div>';
		html += '</div>';
		
		var btn = opts.button || ['check-circle', config.ui.buttons.accept];
		var buttons_html = "";
		buttons_html += '<div class="button phone_collapse" onClick="CodeEditor.hide()"><i class="mdi mdi-close-circle-outline">&nbsp;</i><span>' + config.ui.buttons.cancel + '</span></div>';
		buttons_html += '<div class="button phone_collapse" title="' + encode_attrib_entities(config.ui.tooltips.copy_to_clipboard) + '" onClick="$P().copyCodeToClipboard()"><i class="mdi mdi-clipboard-text-outline">&nbsp;</i><span>' + config.ui.buttons.copy + '</span></div>';
		buttons_html += '<div class="button phone_collapse" title="' + encode_attrib_entities(config.ui.tooltips.upload) + '" onClick="$P().uploadCodeFile()"><i class="mdi mdi-cloud-upload-outline">&nbsp;</i><span>' + config.ui.buttons.upload + '</span></div>';
		buttons_html += `<div id="btn_ceditor_confirm" class="button primary"><i class="mdi mdi-${btn[0]}">&nbsp;</i><span>${btn[1]}</span></div>`;
				
		title += '<div class="dialog_title_widget icon"><button class="link" title="' + encode_attrib_entities(is_maxed ? config.ui.tooltips.editor.minimize : config.ui.tooltips.editor.maximize) + '" onClick="$P().toggleDialogCodeEditorSize(this)">';
		if (is_maxed) title += '<i class="mdi mdi-arrow-bottom-left-thick"></i></button></div>';
		else title += '<i class="mdi mdi-arrow-top-right-thick"></i></button></div>';
		
		title += '<div class="dialog_title_widget icon"><button id="btn_eca_find" class="link" title="' + encode_attrib_entities(config.ui.tooltips.editor.find) + '" onClick="$P().toggleDialogCodeEditorSearch()" data-popoverlay="hide"><i class="mdi mdi-magnify"></i></button></div>';
		
		CodeEditor.showSimpleDialog(title, html, buttons_html);
		
		CodeEditor.onHide = function() {
			// clean shutdown of codemirror
			app.clearError();
			Popover.detach();
			self.editor.setOption('mode', 'text');
			
			if (old_editor) {
				// restore original editor
				self.editor = old_editor;
				self.handleEditorResize(); // in case window resized while in dialog
			}
			else delete self.editor;
		};
		
		CodeEditor.onDragDrop = function(files) {
			// user dropped file on code editor dialog
			var file = files[0]; // only one file
			var reader = new FileReader();
			
			reader.onload = function(e) {
				self.editor.setValue( e.target.result );
				self.editor.focus();
				
				// if format is static, return now, do not auto-detect uploaded text
				if (format) return;
				
				var old_mode = self.editor.getOption('mode');
				if (old_mode.backdrop) old_mode = old_mode.backdrop;
				var mode = app.detectCodemirrorMode(e.target.result) || null;
				
				if (mode != old_mode) {
					Debug.trace('debug', "Detected language: " + mode);
					self.editor.setOption('mode', { name: 'mustache', backdrop: mode });
					self.editor.refresh();
				}
			};
			
			reader.readAsText(file);
		}; // onDragDrop
		
		CodeEditor.onKeyDown = function(event) {
			// prevent esc from canceling if editor is focused
			var key_id = KeySelect.getKeyID(event);
			
			if (key_id == 'Escape') {
				if (document.activeElement && ((document.activeElement.nodeName == 'TEXTAREA') || (document.activeElement.className == 'CodeMirror-code'))) {
					app.focusNext();
					return;
				}
				event.preventDefault();
				CodeEditor.hide();
			}
			else if ((key_id == 'Meta+KeyF') || (key_id == 'Control+KeyF')) {
				event.preventDefault();
				self.toggleDialogCodeEditorSearch();
			}
		};
		
		// now setup the editor itself
		var elem = $('#fe_dialog_editor > .CodeMirror').get(0);
		var mode = null;
		var editor_config = {};
		var error_line = null;
		var clicks_blocked = false;
		
		if (format) {
			if (format == 'gfm') {
				mode = { name: "gfm", gitHubSpice: false };
				editor_config = {
					inputStyle: 'contenteditable',
					spellcheck: true,
					
					extraKeys: {
						'Ctrl-B': function() { self.editToggleBold(); },
						'Ctrl-I': function() { self.editToggleItalic(); },
						
						'Cmd-B': function() { self.editToggleBold(); },
						'Cmd-I': function() { self.editToggleItalic(); }
					}
				};
			}
			else if (format == 'json') {
				mode = 'application/json';
				editor_config = {
					lineNumbers: true
				};
			}
			else mode = app.cmLangMap[format] || format;
		}
		else if (code.length) {
			mode = app.detectCodemirrorMode(code) || null;
			Debug.trace('debug', "Detected initial language: " + mode);
		}
		
		if (opts.editor_config) merge_hash_into(editor_config, opts.editor_config);
		
		this.editor = CodeMirror(
			function(cm_elem) {
				// replace fake codemirror with real one
				elem.replaceWith(cm_elem);
				if (is_maxed) cm_elem.classList.add('maximize');
			}, 
			Object.assign( {}, config.editor_defaults, editor_config, {
				mode: { name: 'mustache', backdrop: mode },
				theme: app.getCodemirrorTheme(),
				scrollbarStyle: "simple",
				value: code
			} )
		);
		
		if (!format) this.setupEditorAutoDetect();
		
		this.editor.on('change', function() {
			// clear error state on input
			if (error_line) {
				self.editor.removeLineClass(error_line, "background", "cm-error-line");
				app.clearError();
				error_line = null;
			}
			
			// and block clicks outside to prevent data loss
			if (!clicks_blocked) {
				$('#ceditor_overlay').off('click');
				clicks_blocked = true;
			}
		});
		
		// handle apply button
		$('#btn_ceditor_confirm').on('click', function() {
			app.clearError();
			var value = self.editor.getValue();
			
			if (format == 'json') {
				// let's validate the json for the user, and why not
				try { JSON.parse(value); }
				catch (err) {
					app.doError('editor_json_validation_failed', { error: encode_entities(String(err)) });
					
					// if the error contains a line number (i.e. chrome / firefox) mark it
					if (err.toString().match(/\bline\s+(\d+)\s+column\s+(\d+)/)) {
						var line_num = parseInt( RegExp.$1 );
						error_line = self.editor.getLineHandle( line_num - 1);
						self.editor.addLineClass(error_line, "background", "cm-error-line");
					}
					return;
				}
			} // json
			
			Popover.detach();
			if (!opts.no_hide) CodeEditor.hide();
			callback(value);
		});
		
		this.editor.focus();
	}
	
	toggleDialogCodeEditorSearch() {
		// open or close the search arrow box
		var self = this;
		var cm = this.editor;
		var $elem = $('#btn_eca_find');
		
		if ($elem.hasClass('popped')) {
			Popover.detach();
			return;
		}
		
		var html = '';
		html += '<div class="sel_dialog_label">' + config.ui.labels.editor_find_inside + '</div>';
		html += '<div class="sel_dialog_search_container">';
			html += '<input type="text" id="fe_sel_dialog_text" class="sel_dialog_search" style="border-radius:2px;" autocomplete="off" value=""/>';
			html += '<div class="sel_dialog_search_icon"><i class="mdi mdi-magnify"></i></div>';
		html += '</div>';
		
		html += '<div id="d_sel_dialog_caption" class="sel_dialog_caption" style="display:none"></div>';
		
		html += '<div class="sel_dialog_button_container">';
			html += '<div class="button" id="btn_sel_dialog_close">' + config.ui.buttons.close + '</div>';
			html += '<div class="button primary" id="btn_sel_dialog_find">' + config.ui.buttons.find_next + '</div>';
		html += '</div>';
		
		Popover.attach( $elem, '<div style="padding:15px;">' + html + '</div>', true );
		
		var $input = $('#fe_sel_dialog_text');
		var $caption = $('#d_sel_dialog_caption');
		var matches = null;
		var line = null;
		
		function clearMatch() {
			if (line) cm.removeLineClass(line, 'background', 'cm-find-line');
			line = null;
		}
		
		var doFind = function(backwards) {
			var value = $input.val();
			if (!value.length) {
				$caption.hide();
				clearMatch();
				matches = null;
				return;
			}
			
			if (!matches) {
				// find all matches first
				matches = [];
				var cursor = cm.getSearchCursor(value, CodeMirror.Pos(cm.firstLine(), 0), {
					caseFold: true
				});
				
				while (cursor.findNext()) {
					matches.push({ from: cursor.from(), to: cursor.to() });
				}
			}
			
			if (!matches.length) {
				$caption.show().text(config.ui.labels.editor_no_results);
				clearMatch();
				return;
			}
			
			var start = cm.getCursor(backwards ? 'from' : 'to');
			var count = matches.length;
			var matchIdx = -1;
			
			// now find where we are in the matched set
			if (backwards) {
				matchIdx = count - 1;
				while (matchIdx >= 0 && CodeMirror.cmpPos(matches[matchIdx].to, start) > 0) {
					matchIdx--;
				}
				if (matchIdx < 0) matchIdx = count - 1;
			}
			else {
				matchIdx = matches.findIndex(function(result) {
					return CodeMirror.cmpPos(result.from, start) >= 0;
				});
				if (matchIdx < 0) matchIdx = 0;
			}
			
			var match = matches[matchIdx];
			cm.setSelection( match.from, match.to );
			$caption.show().text( substitute(matches.length == 1 ? config.ui.labels.editor_result_one : config.ui.labels.editor_result_many, {
				current: matchIdx + 1,
				count: commify(matches.length)
			}) );
			
			clearMatch();
			line = cm.addLineClass(match.from.line, 'background', 'cm-find-line');
			cm.scrollIntoView(match, 30);
		}; // doFind
		
		Popover.onKeyDown = function(event) {
			// handle keydown while popover is active
			var key_id = KeySelect.getKeyID(event);
			console.log(key_id);
			
			if (key_id == 'Escape') {
				// close search widget
				event.preventDefault();
				Popover.detach();
			}
			else if ((key_id == 'Meta+KeyG') || (key_id == 'Control+KeyG')) {
				// find next
				event.preventDefault();
				doFind();
			}
			else if ((key_id == 'Shift+Meta+KeyG') || (key_id == 'Shift+Control+KeyG')) {
				// find prev
				event.preventDefault();
				doFind(true);
			}
		}; // onKeyDown
		
		$('#btn_sel_dialog_close').on('click', () => Popover.detach() );
		$('#btn_sel_dialog_find').on('click', event => doFind( event.shiftKey || event.altKey ) );
		
		$input.focus().on('keydown', function(event) {
			// capture enter key
			if ((event.keyCode == 13) && this.value.length) {
				event.preventDefault();
				event.stopPropagation();
				doFind( event.shiftKey || event.altKey );
			}
		}).on('input', function(event) {
			// clear previous matches on input
			$caption.hide();
			matches = null;
		});
		
		$elem.addClass('popped');
		Popover.onDetach = function() { 
			$elem.removeClass('popped');
			clearMatch();
			matches = null;
			try { cm.focus(); } catch(e) {;}
		};
	}
	
	toggleDialogCodeEditorSize(span) {
		// toggle code editor dialog size between normal and maximum
		var $cm = $('#fe_dialog_editor > .CodeMirror');
		
		if ($cm.hasClass('maximize')) {
			$cm.removeClass('maximize');
			$(span).attr('title', config.ui.tooltips.editor.maximize).html( '<i class="mdi mdi-arrow-top-right-thick"></i>' );
			app.setPref('code_editor_max', false);
		}
		else {
			$cm.addClass('maximize');
			$(span).attr('title', config.ui.tooltips.editor.minimize).html( '<i class="mdi mdi-arrow-bottom-left-thick"></i>' );
			app.setPref('code_editor_max', true);
		}
		
		this.editor.refresh();
		CodeEditor.autoResize();
		Popover.detach();
	}
	
	uploadCodeFile() {
		// user clicked "Upload" inside code editor dialog
		var self = this;
		var $file = $('#fe_code_import');
		if ($file.length) $file.remove();
		$file = $('<input type="file" id="fe_code_import" accept=".txt,.html,.css,.js,.json,.ts,.jsx,.tsx,.py,.sh,.c,.cpp,.h,.hpp,.md,.yaml,.yml,.xml,.csv,.ini,.log,.conf,.php,.rb,.pl,.ics,.ical" style="display:none">').appendTo('body');
		
		$file.on('change', function() {
			if (this.files && this.files.length && CodeEditor.onDragDrop) CodeEditor.onDragDrop( this.files );
			$file.remove();
		});
		
		$file[0].click();
	}
	
	expandInlineImages(elem) {
		// expand all inline image URLs in doc
		var self = this;
		if (!elem) elem = this.div;
		else if (typeof(elem) == 'string') elem = $(elem);
		
		elem.find('div.markdown-body p img').each( function() {
			var $this = $(this);
			if (!$this.hasClass('inline_image')) {
				$this.addClass('inline_image').click( function() { window.open(this.src); } );
			}
		});
		
		// elem.find('div.markdown-body p a').each( function() {
		// 	var $this = $(this);
		// 	var href = $this.attr('href') || '';
		// 	if (!href.match(/\.(jpg|jpeg|gif|png)(\?|$)/i)) return; // supported images only
		// 	if ($this.data('expanded')) return; // do not re-expand an expanded link
		// 	if ($this.next().length) return; // only process links at the end of parent blocks
			
		// 	$this.after('<img src="' + href + '" class="inline_image" onClick="window.open(this.src)">');
		// 	// $this.data('expanded', true);
		// 	$this.remove();
		// });
	}
	
	fixDocumentLinks(elem) {
		// fix all local links to point back to #Docs
		if (!elem) elem = this.div;
		else if (typeof(elem) == 'string') elem = $(elem);
		var doc = this.args.doc;
		
		elem.find('div.markdown-body').find('a[href]').each( function() {
			var $this = $(this);
			var href = $this.attr('href');
			if (href.match(/^(\w+)\.md$/)) {
				// link to doc
				$this.attr('href', href.replace(/^(\w+)\.md$/, '#Docs/$1'));
			}
			else if (href.match(/^(\w+)\.md\#(\S+)$/)) {
				// link to section in specific doc
				$this.attr('href', href.replace(/^(\w+)\.md\#(\S+)$/, '#Docs/$1/$2'));
			}
			else if (href.match(/^\#(\S+)$/) && doc) {
				// link to section in current doc
				$this.attr('href', href.replace(/^\#(\S+)$/, '#Docs/' + doc + '/$1') );
			}
		} );
	}
	
	confettiParty() {
		// yay!
		var count = 200;
		var defaults = {
			origin: { y: 0.7 }
		};
		
		function fire(particleRatio, opts) {
			app.confetti({
				...defaults,
				...opts,
				particleCount: Math.floor(count * particleRatio)
			});
		};
		
		fire(0.25, {
			spread: 26,
			startVelocity: 55,
		});
		fire(0.2, {
			spread: 60,
		});
		fire(0.35, {
			spread: 100,
			decay: 0.91,
			scalar: 0.8
		});
		fire(0.1, {
			spread: 120,
			startVelocity: 25,
			decay: 0.92,
			scalar: 1.2
		});
		fire(0.1, {
			spread: 120,
			startVelocity: 45,
		});
	}
	
	// 
	// Toggle Boxes
	// 
	
	setupToggleBoxes(elem) {
		// make toggle boxes animate smoothly
		var self = this;
		if (!elem) elem = this.div;
		else if (typeof(elem) == 'string') elem = $(elem);
		
		elem.find('div.box.toggle').each( function() {
			self.setupToggleBox( $(this) );
		});
	}
	
	setupToggleBox($box) {
		// setup single toggle box
		var self = this;
		var $icon = $box.find('> div.box_title > i').first();
		var $title = $box.find('> div.box_title > span').first();
		var $content = $box.find('> div.box_content');
		
		var state = app.getPref('toggle_boxes.' + $box.prop('id')) || 'expanded';
		if (state == 'expanded') $box.addClass('expanded');
		
		if ($box.hasClass('expanded')) {
			// $content.scrollTop(0).css('height', $content[0].scrollHeight);
		}
		else {
			$content.css('height', 0); // .scrollTop( $content[0].scrollHeight );
		}
		
		$icon.addClass('mdi mdi-chevron-down');
		
		$icon.off('mouseup').on('mouseup', function() {
			self.toggleBox(this);
		});
		$title.off('mouseup').on('mouseup', function() {
			self.toggleBox(this);
		});
	}
	
	toggleBox(elem) {
		// toggle details section open/closed
		var $box = $(elem).closest('div.box.toggle');
		if ($box.hasClass('expanded')) this.collapseToggleBox($box);
		else this.expandToggleBox($box);
	}
	
	collapseToggleBox($box) {
		// collapse toggle box
		var self = this;
		var $content = $box.find('> div.box_content');
		
		if ($box.hasClass('expanded')) {
			$box.removeClass('expanded');
			
			$content.scrollTop(0).css('height', $content[0].scrollHeight);
			
			$content.stop().animate({
				scrollTop: $content[0].scrollHeight,
				height: 0
			}, {
				duration: app.reducedMotion() ? 1 : 400,
				easing: 'easeOutQuart',
				complete: function() { self.updateBoxButtonFloaterState(); }
			});
			
			if ($box.prop('id')) app.setPref('toggle_boxes.' + $box.prop('id'), 'collapsed');
		}
	}
	
	expandToggleBox($box) {
		// expand toggle box
		var self = this;
		var $content = $box.find('> div.box_content');
		
		if (!$box.hasClass('expanded')) {
			$box.addClass('expanded');
			
			$content.css('height', 0).scrollTop( $content[0].scrollHeight );
			
			$content.stop().animate({
				scrollTop: 0,
				height: $content[0].scrollHeight
			}, {
				duration: app.reducedMotion() ? 1 : 400,
				easing: 'easeOutQuart',
				complete: function() { $content.css('height', 'auto'); self.updateBoxButtonFloaterState(); }
			});
			
			if ($box.prop('id')) app.setPref('toggle_boxes.' + $box.prop('id'), 'expanded');
		}
	}
	
	//
	// Sortble grid stuff
	//
	
	getSortedTableRows(id) {
		// get sorted (and filtered!) table rows
		var opts = this.tables[id];
		var sort_by = opts.sort_by;
		var sort_dir = opts.sort_dir;
		var sort_type = 'number';
		if (opts.rows.length && (typeof(opts.rows[0][sort_by]) == 'string')) sort_type = 'string';
		
		// apply filter
		var rows = [];
		if (typeof(opts.filter) == 'function') {
			// custom filter function
			rows = opts.rows.filter( opts.filter );
		}
		else {
			// default string regex match
			var filter_re = new RegExp( escape_regexp(opts.filter) || '.*', 'i' );
			rows = opts.rows.filter( function(row) {
				var blob = hash_values_to_array(row).join(' ');
				return !!blob.match( filter_re );
			} );
		}
		
		// apply custom sort
		rows.sort( function(a, b) {
			if (sort_type == 'number') {
				return( (a[sort_by] - b[sort_by]) * sort_dir );
			}
			else {
				return( a[sort_by].toString().localeCompare(b[sort_by]) * sort_dir );
			}
		});
		
		return rows;
	}
	
	updateTableRows(id, rows) {
		// replace sorted table rows, redraw
		var opts = this.tables[id];
		if (rows) opts.rows = rows;
		
		var disp_rows = this.getSortedTableRows( opts.id );
		
		// redraw pagination thing
		this.div.find('#st_hinfo_' + opts.id).html(
			this.getTableHeaderInfo(id, disp_rows) 
		);
		
		// redraw rows
		this.div.find('#st_' + opts.id).html( 
			this.getTableColumnHTML( opts.id ) + 
			this.getTableContentHTML( opts.id, disp_rows ) 
		);
	}
	
	applyTableFilter(elem) {
		// key typed in table filter box, redraw
		var id = $(elem).data('id');
		var opts = this.tables[id];
		opts.filter = $(elem).val();
		
		var disp_rows = this.getSortedTableRows( opts.id );
		
		// redraw pagination thing
		this.div.find('#st_hinfo_' + opts.id).html(
			this.getTableHeaderInfo(id, disp_rows) 
		);
		
		// redraw rows
		this.div.find('#st_' + opts.id).html( 
			this.getTableColumnHTML( opts.id ) + 
			this.getTableContentHTML( opts.id, disp_rows ) 
		);
	}
	
	getTableItemLabel(opts, count) {
		// Use the table's plural label when supplied, or derive it for legacy callers.
		if (count == 1) return opts.item_name;
		return opts.item_name_plural ?? pluralize(opts.item_name);
	}
	
	getTableHeaderInfo(id, disp_rows) {
		// construct HTML for sortable table header info widget
		var opts = this.tables[id];
		var labels = config.ui.labels.sortable_table;
		var total = opts.rows.length;
		var column = String(opts.column_labels[opts.column_ids.indexOf(opts.sort_by)]);
		var filtered = disp_rows.length < total;
		
		var html = substitute(filtered ? labels.filtered_sorted : labels.sorted, {
			shown: commify(disp_rows.length),
			total: commify(total),
			items: this.getTableItemLabel(opts, total),
			column
		});
		html += ' <i class="mdi mdi-menu-' + ((opts.sort_dir == 1) ? 'up' : 'down') + '"></i>';
		
		return html;
	}
	
	getTableColumnHTML(id) {
		// construct HTML for sortable table column headers (THs)
		var opts = this.tables[id];
		var html = '';
		html += '<ul class="grid_row_header">';
		
		opts.column_ids.forEach( function(col_id, idx) {
			var col_label = opts.column_labels[idx];
			if (!col_id) {
				html += '<div>' + col_label + '</div>';
				return;
			}
			var classes = ['st_col_header'];
			var icon = '';
			if (col_id == opts.sort_by) {
				classes.push('active');
				icon = ' <i class="mdi mdi-menu-' + ((opts.sort_dir == 1) ? 'up' : 'down') + '"></i>';
			}
			html += '<div class="' + classes.join(' ') + '" data-id="' + opts.id + '" data-col="' + col_id + '" onClick="$P().toggleTableSort(this)">' + col_label + icon + '</div>';
		});
		
		html += '</ul>';
		return html;
	}
	
	getTableContentHTML(id, disp_rows) {
		// construct HTML for sortable table content (rows)
		var opts = this.tables[id];
		var html = '';
		var bold_idx = opts.column_ids.indexOf( opts.sort_by );
		
		var len = disp_rows.length;
		var max_rows = config.max_table_rows || 0;
		var chopped = 0;
		if (max_rows && (disp_rows.length > max_rows)) {
			chopped = disp_rows.length - max_rows;
			len = max_rows;
		}
		
		for (var idx = 0; idx < len; idx++) {
			var row = disp_rows[idx];
			var tds = opts.callback(row, idx);
			if (tds.insertBefore) html += tds.insertBefore;
			html += '<ul class="grid_row ' + (tds.className || '') + '">';
			for (var idy = 0, ley = tds.length; idy < ley; idy++) {
				html += '<div' + ((bold_idx == idy) ? ' style="font-weight:bold"' : '') + '>' + tds[idy] + '</div>';
			}
			html += '</ul>';
			if (tds.insertAfter) html += tds.insertAfter;
		} // foreach row
		
		if (!disp_rows.length) {
			html += '<ul class="grid_row_empty"><div style="grid-column: 1 / -1;">';
			html += substitute(config.ui.labels.sortable_table.empty, { items: this.getTableItemLabel(opts, 0) });
			html += '</div></ul>';
		}
		else if (chopped) {
			html += '<ul class="grid_row_more"><div style="grid-column: 1 / -1;">';
			html += substitute(config.ui.labels.sortable_table.truncated, {
				count: commify(chopped), items: this.getTableItemLabel(opts, chopped)
			});
			html += '</div></ul>';
		}
		
		return html;
	}
	
	toggleTableSort(elem) {
		var id = $(elem).data('id');
		var col_id = $(elem).data('col');
		var opts = this.tables[id];
		
		// swap sort dir or change sort column
		if (col_id == opts.sort_by) {
			// swap dir
			opts.sort_dir *= -1;
		}
		else {
			// same sort dir but change column
			opts.sort_by = col_id;
		}
		
		// save sort options in prefs
		app.setPref(`tables.${id}.sort_by`, opts.sort_by);
		app.setPref(`tables.${id}.sort_dir`, opts.sort_dir);
		
		var disp_rows = this.getSortedTableRows( opts.id );
		
		// redraw pagination thing
		this.div.find('#st_hinfo_' + opts.id).html(
			this.getTableHeaderInfo(id, disp_rows) 
		);
		
		// redraw grid
		this.div.find('#st_' + opts.id).html( 
			this.getTableColumnHTML(id) + 
			this.getTableContentHTML( opts.id, disp_rows ) 
		);
	}
	
	getSortableTable(rows, opts, callback) {
		// get HTML for sortable and filterable table
		// opts: { id, item_name, item_name_plural, sort_by, sort_dir, filter, column_ids, column_labels }
		var self = this;
		var html = '';
		if (!this.tables) this.tables = {};
		
		// pull in args from localized ui config
		if (opts.id) {
			if (config.ui.dom[opts.id]) merge_hash_into( opts, config.ui.dom[opts.id] );
			else if (config.ui.pages[this.ID] && config.ui.pages[this.ID][opts.id]) merge_hash_into( opts, config.ui.pages[this.ID][opts.id] );
		}
		
		opts.sort_by = app.getPref(`tables.${opts.id}.sort_by`) || get_path(config, `tables.${opts.id}.sort_by`) || opts.sort_by;
		opts.sort_dir = app.getPref(`tables.${opts.id}.sort_dir`) || get_path(config, `tables.${opts.id}.sort_dir`) || opts.sort_dir;
		
		// retrieve previous settings if applicable
		if (this.tables[ opts.id ]) {
			if (this.tables[ opts.id ].filter) opts.filter = this.tables[ opts.id ].filter;
			if (this.tables[ opts.id ].sort_by) opts.sort_by = this.tables[ opts.id ].sort_by;
			if (this.tables[ opts.id ].sort_dir) opts.sort_dir = this.tables[ opts.id ].sort_dir;
		}
		
		// save in page for resort / filtering
		opts.rows = rows;
		opts.callback = callback;
		this.tables[ opts.id ] = opts;
		
		var disp_rows = this.getSortedTableRows( opts.id );
		
		if (!opts.hide_pagination) {
			// pagination
			html += '<div class="data_grid_pagination">';
			
				html += '<div style="text-align:left" id="st_hinfo_' + opts.id + '">';
					html += this.getTableHeaderInfo( opts.id, disp_rows );
				html += '</div>';
				
				html += '<div style="text-align:center">';
					html += '&nbsp;';
				html += '</div>';
				
				html += '<div style="text-align:right">';
					html += this.getTablePageLabel(1, 1);
				html += '</div>';
			
			html += '</div>';
			
			html += '<div ' + ((app.user?.wide_tables) ? 'class="data_grid_horiz_scroll_wrapper"' : '') + ' style="margin-top:5px;">';
		}
		else {
			// no pagination
			html += '<div ' + ((app.user?.wide_tables) ? 'class="data_grid_horiz_scroll_wrapper"' : '') + '>';
		}
		
		var tattrs = opts.attribs || {};
		if (opts.class) tattrs.class = opts.class;
		if (!tattrs.class) {
			tattrs.class = 'data_grid';
			if (opts.item_name.match(/^\w+$/)) tattrs.class += ' ' + opts.item_name + '_grid';
		}
		if (app.user?.wide_tables) tattrs.class = 'data_grid';
		if (!tattrs.style) tattrs.style = '';
		tattrs.style += 'grid-template-columns: repeat(' + opts.column_ids.length + ', auto);';
		html += '<div id="st_' + opts.id + '" ' + compose_attribs(tattrs) + '>';
		
			html += this.getTableColumnHTML( opts.id );
			html += this.getTableContentHTML( opts.id, disp_rows );
		
		html += '</div>'; // scroll wrapper
		html += '</div>'; // grid
		
		return html;
	}
	
};
