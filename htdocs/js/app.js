// xyOps Web App
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

if (!window.app) throw new Error("App Framework is not present.");

app.extend({
	
	name: '',
	epoch: time_now(),
	preload_images: [],
	plain_text_post: false,
	activeJobs: {},
	pageSnapshots: {},
	pageDrafts: {},
	serverCache: {},
	tracks: {},
	cssVarCache: {},
	ticketCountCache: {},
	scenes: [],
	default_prefs: {
		
	},
	debug_cats: {
		all: true,
		api: true,
		comm: false
	},
	
	colors: ["#008FFB", "#00E396", "#FEB019", "#FF4560", "#775DD0", "#3F51B5", "#4CAF50", "#546E7A", "#D4526E", "#A5978B", "#C7F464", "#81D4FA", "#2B908F", "#F9A3A4", "#90EE7E", "#FA4443", "#449DD1", "#F86624", "#69D2E7", "#EA3546", "#662E9B", "#C5D86D", "#D7263D", "#1B998B", "#2E294E", "#F46036", "#E2C044", "#662E9B", "#F86624", "#F9C80E", "#EA3546", "#43BCCD", "#5C4742", "#A5978B", "#8D5B4C", "#5A2A27", "#C4BBAF", "#A300D6", "#7D02EB", "#5653FE", "#2983FF", "#00B1F2", "#03A9F4", "#33B2DF", "#4ECDC4", "#13D8AA", "#FD6A6A", "#F9CE1D", "#FF9800"],
	
	cmLangMap: {
		"go": "text/x-go",
		"javascript": "application/javascript",
		"json": "application/json",
		"perl": "text/x-perl",
		"php": "text/x-php",
		"python": "text/x-python",
		"shell": "text/x-sh",
		"powershell": "application/x-powershell",
		"xml": "text/xml"
	},
	cmThemeMap: {
		"light": "one-light",
		"dark": "one-dark"
	},
	
	receiveConfig: function(resp) {
		// receive config from server
		if (resp.code) return this.handleConfigError(resp);
		
		delete resp.code;
		window.config = resp.config;
		
		// add our custom icon names
		iconFontNames.push('xyops');
		iconFontNames.sort();
		
		// add progress bar into CodeEditor
		CodeEditor.showProgress = Dialog.showProgress;
		CodeEditor.hideProgress = Dialog.hideProgress;
		
		// set logo image
		$('div.sidebar > div.title').css('background-image', 'url(' + config.logo_url + ')');
		
		// apply menu item max
		SingleSelect.maxMenuItems = config.max_menu_items || 1000;
		
		// extend marked with our customizations
		marked.use({ renderer: {
			link(href, title, text) {
				const titleAttr = title ? ` title="${title}"` : '';
				if (href.match(/^\w+\:\/\//) && !text.match(/<.+>/)) return `<a href="${href}" target="_blank"${titleAttr}>${text}<i style="padding-left:3px" class="mdi mdi-open-in-new"></i></a>`;
				else return `<a href="${href}" ${titleAttr}>${text}</a>`;
			},
			checkbox(checked) {
				const icon = checked ? 'mdi-checkbox-marked-outline' : 'mdi-checkbox-blank-outline';
				return `<i class="mdi ${icon}" aria-hidden="true"></i>`;
			},
			blockquote: function(html) {
				html = html.trim().replace(/^<p>([\s\S]+)<\/p>$/, '$1');
				
				if (html.match(/^\[\!(\w+)\]\s*/)) {
					var type = RegExp.$1.toLowerCase();
					var title = config.ui.labels.blocknote[type];
					if (typeof(title) != 'string') title = ucfirst(type);
					var icons = { note: 'information-outline', tip: 'lightbulb-on-outline', important: 'alert-decagram', warning: 'alert-circle', caution: 'fire-alert' };
					var icon = icons[type];
					
					html = html.replace(/^\[\!(\w+)\]\s*/, '');
					return `<div class="blocknote ${type}"><div class="bn_title"><i class="mdi mdi-${icon}">&nbsp;</i>${title}</div><div class="bn_content">${html}</div></div>`;
				}
				else return `<blockquote>${html}</blockquote>`;
			}
		} });
		
		// setup audio subsystem
		this.initAudio();
		
		// load prefs and populate for first time users
		this.initPrefs();
		
		// allow special pref to enable debug
		if (this.getPref('debug')) config.debug = true;
		
		if (config.debug) {
			Debug.enable( this.debug_cats );
			Debug.trace('system', "xyOps Client Starting Up");
			
			window.addEventListener('error', function(event) { 
				const message = event.error?.message || String(event.error || event.message || config.ui.errors.javascript_error_unknown);
				app.showMessage( 'critical', substitute(config.ui.errors.javascript_error, { message }), 0 );
			} );
		}
		
		// setup theme (light / dark)
		this.initTheme();
		
		// check for prefers-reduced-motion
		this.initAccessibility();
		
		for (var key in resp) {
			this[key] = resp[key];
		}
		
		// config blob should have epoch, so track delta from it
		this.serverPerfStart = performance.now();
		
		// allow visible app name to be changed in config
		this.name = config.name;
		
		if (!this.config.Page) this.config.Page = [
			{ ID: 'Dashboard' },
			{ ID: 'Docs' },
			{ ID: 'Login' },
			{ ID: 'Events' },
			{ ID: 'Workflows' },
			{ ID: 'Job' },
			{ ID: 'Search' },
			{ ID: 'MyAccount' },
			{ ID: 'MySecurity' },
			{ ID: 'MySettings' },
			{ ID: 'APIKeys' },
			{ ID: 'Groups' },
			{ ID: 'Monitors' },
			{ ID: 'AlertSetup' },
			{ ID: 'Categories' },
			{ ID: 'Channels' },
			{ ID: 'WebHooks' },
			{ ID: 'Buckets' },
			{ ID: 'Secrets' },
			{ ID: 'Tickets' },
			{ ID: 'Plugins' },
			{ ID: 'Tags' },
			{ ID: 'Roles' },
			{ ID: 'Users' },
			{ ID: 'ActivityLog' },
			{ ID: 'Conductors' },
			{ ID: 'Config' },
			{ ID: 'LogViewer' },
			{ ID: 'Servers' },
			{ ID: 'ServerHist' },
			{ ID: 'GroupHist' },
			{ ID: 'Snapshots' },
			{ ID: 'Alerts' },
			{ ID: 'System' },
			{ ID: 'Magic' },
			{ ID: 'Marketplace' }
		];
		if (!this.config.DefaultPage) this.config.DefaultPage = 'Dashboard';
		
		// did we try to init and fail?  if so, try again now
		if (this.initReady) {
			Dialog.hideProgress();
			delete this.initReady;
			this.init();
		}
	},
	
	init: function() {
		// initialize application
		if (this.abort) return; // fatal error, do not initialize app
		
		if (!this.config) {
			// must be in master server wait loop
			this.initReady = true;
			return;
		}
		
		// preload a few essential images
		for (var idx = 0, len = this.preload_images.length; idx < len; idx++) {
			var filename = '' + this.preload_images[idx];
			var img = new Image();
			img.src = '/images/'+filename;
		}
		
		// setup month day cache
		this.lastMonthDayCache = {};
		
		// precompile regexpes
		this.hostnameStrip = new RegExp( config.hostname_display_strip );
		this.ipAddressStrip = new RegExp( config.ip_display_strip );
		
		// pop version into footer
		$('#d_footer_copyright').html( substitute(config.ui.labels.footer_copyright, {
			year: (new Date()).getFullYear(),
			company: this.config.company || config.ui.labels.footer_company
		}) );
		$('#d_footer_version').html( substitute(config.ui.labels.footer_version, { version: String(this.version) }) );
		
		// some css munging for browser weirdness
		var ua = navigator.userAgent;
		if (ua.match(/Safari/) && !ua.match(/(Chrome|Opera|Edge)/)) {
			$('body').addClass('safari');
			this.safari = true;
		}
		else if (ua.match(/Chrome/)) {
			$('body').addClass('chrome');
		}
		else if (ua.match(/Firefox/)) {
			$('body').addClass('firefox');
		}
		
		// hook up mobile sidebar pullover
		$('#d_sidebar_toggle').on('mouseup', function() { app.pullSidebar(); } );
		
		window.addEventListener( "scroll", this.onScroll.bind(this), false );
		window.addEventListener( "scroll", debounce(this.onScrollDelay.bind(this), 250), false );
		document.addEventListener( "visibilitychange", this.onVisibility.bind(this), false );
		
		// init all extensions
		this.extensions.forEach( function(ext) {
			if (!ext.obj || !ext.obj.init) return;
			Debug.trace('system', "Initializing extension: " + ext.id);
			try { ext.obj.init(); }
			catch (err) { console.error(err); }
		} );
		
		if (this.getPref('scene')) this.setScene( this.getPref('scene') );
		
		this.cacheBust = time_now();
		this.page_manager = new PageManager( always_array(config.Page) );
		
		// special hook for redirecting #NUM --> ticket view
		var hashchange = function(event) {
			var parts = window.location.href.split(/\#/);
			var anchor = parts[1];
			if (anchor && anchor.match(/^\d+$/)) {
				// shortcut: #1234 --> #Tickets?sub=view&num=1234
				history.replaceState( null, '', '#Tickets?sub=view&num=' + anchor );
			}
		};
		window.addEventListener("hashchange", hashchange);
		
		// catch initial #NUMBER and replaceState so Nav doesn't choke
		hashchange();
		
		if (!Nav.inited) Nav.init();
	},
	
	handleConfigError: function(resp) {
		// handle config error (i.e. "master")
		// The error screen can run before the UI catalog arrives.
		if (resp.config) window.config = resp.config;
		
		if (!resp.host) {
			Dialog.showProgress( 1.0, "Waiting for Conductor Server..." );
			setTimeout( function() { load_script('/api/app/config'); }, 5000 );
			return;
		}
		
		// user landed on a backup server, or other error
		Dialog.hide();
		
		this.initPrefs();
		this.initTheme();
		this.initAccessibility();
		
		var html = '';
		var is_error = !resp.type || (resp.type == 'error');
		var title_style = '';
		if (is_error) title_style = 'color:var(--red)';
		
		html += '<div class="dialog inline wider">';
			html += '<div class="dialog_title" style="font-size:16px; ' + title_style + '">' + strip_html(resp.title || 'An Error Occurred') + '</div>';
			html += '<div class="box_content" style="font-size:14px; line-height:18px;">' + strip_html(resp.description) + '</div>';
		html += '</div>';
		
		$('div.main').html(html);
		
		app.showSidebar(false);
		app.setWindowTitle( strip_html(resp.title || "Error") );
		// app.setHeaderTitle( '<i class="mdi mdi-alert-circle-outline">&nbsp;</i>Error' );
		if (is_error) $('div.header_title').addClass('error');
		$('body').addClass('login');
		
		if (resp.version) $('#d_footer_version').html( "Version " + resp.version );
	},
	
	presortTables: function() {
		// pre-sort tables by sort order, or by title
		['api_keys', 'groups', 'plugins', 'categories', 'events', 'channels', 'monitors', 'alerts', 'tags', 'secrets', 'web_hooks'].forEach( function(key) {
			if (app[key].length && ('sort_order' in app[key][0])) {
				app[key].sort( function(a, b) {
					return (a.sort_order < b.sort_order) ? -1 : 1;
				} );
			}
			else {
				app[key].sort( function(a, b) {
					return a.title.toLowerCase().localeCompare( b.title.toLowerCase() );
				} );
			}
		} );
		
		app.users.sort( function(a, b) {
			return a.full_name.toLowerCase().localeCompare( b.full_name.toLowerCase() );
		} );
	},
	
	showSidebar: function(visible) {
		// show or hide sidebar
		if (visible) {
			$('body').addClass('sidebar');
			$('div.header').css('background-image', 'none');
		}
		else {
			$('body').removeClass('sidebar');
			if (window.config) $('div.header').css('background-image', 'url(' + config.logo_url + ')');
		}
	},
	
	onThemeChange: function(theme) {
		// called when theme changes
		if (app.page_manager && app.page_manager.current_page_id) {
			var page = app.page_manager.find(app.page_manager.current_page_id);
			if (page && page.onThemeChange) page.onThemeChange( theme );
		}
		
		// update highlight.js css
		var $head = $('head');
		$head.find('link[hljs]').remove();
		
		switch (theme) {
			case 'light': $head.append('<link rel="stylesheet" href="/css/atom-one-light.css" hljs>'); break;
			case 'dark': $head.append('<link rel="stylesheet" href="/css/atom-one-dark.css" hljs>'); break;
		}
		
		// clear css variable cache on theme change
		this.cssVarCache = {};
	},
	
	updateHeaderInfo: function(bust) {
		// update top-right display
		var html = '';
		var tooltips = config.ui.tooltips;
		var account_title = substitute( tooltips.my_account, { name: app.user.full_name ?? '' } );
		var avatar = this.getUserAvatarURL( this.retina ? 64 : 32, bust );
		
		html += `<div class="header_widget icon danger" title="${encode_attrib_entities(config.ui.buttons.logout)}" onClick="app.doConfirmLogout()"><i class="mdi mdi-power-standby"></i></div>`;
		html += `<div id="d_my_account" class="header_widget user" style="background-image:url(${avatar})" onClick="app.doMyAccount()" title="${encode_attrib_entities(account_title)}"></div>`;
		html += `<div id="d_my_settings" class="header_widget icon" title="${encode_attrib_entities(tooltips.my_preferences)}" onClick="app.doMySettings()"><i class="mdi mdi-tune-vertical-variant"></i></div>`;
		html += `<div id="d_theme_ctrl" class="header_widget icon" onClick="app.openThemeSelector()" title="${encode_attrib_entities(config.ui.titles.select_header_theme)}"></div>`;
		html += `<div id="d_header_clock" class="header_widget combo" onClick="app.openScheduleSelector()" title="${encode_attrib_entities(tooltips.toggle_scheduler)}">...</div>`;
		
		html += `<div id="d_job_counter" class="header_widget combo marquee" onClick="app.goJobs()" title="${encode_attrib_entities(tooltips.active_jobs)}" style="display:none">...</div>`;
		html += `<div id="d_pending_counter" class="header_widget combo" onClick="app.goPending()" title="${encode_attrib_entities(tooltips.pending_jobs)}" style="display:none">...</div>`;
		html += `<div id="d_alert_counter" class="header_widget combo red" onClick="app.goAlerts()" title="${encode_attrib_entities(tooltips.active_alerts)}" style="display:none">...</div>`;
		
		$('#d_header_user_container').html( html ).buttonize('.header_widget');
		
		this.$headerClock = $('#d_header_clock');
		this.$alertCounter = $('#d_alert_counter');
		this.$jobCounter = $('#d_job_counter');
		this.$pendingCounter = $('#d_pending_counter');
		
		// reapply theme so header widget is updated
		this.setTheme( this.getPref('theme') || 'auto' );
		
		this.initSidebarTabs();
		this.updateHeaderClock();
		
		this.updateJobCounter();
		this.updateAlertCounter();
	},
	
	goAlerts: function() {
		Nav.go('Alerts');
	},
	
	goJobs: function() {
		// jump into job if only 1 active, otherwise jump to dash
		if (num_keys(this.activeJobs) == 1) {
			var job_id = first_key(this.activeJobs);
			Nav.go('Job?id=' + job_id);
		}
		else Nav.go('Dashboard');
	},
	
	goPending: function() {
		Nav.go('Dashboard');
	},
	
	updateAlertCounter: function() {
		// update alert counter
		var num_alerts = num_keys( this.activeAlerts || {} );
		
		if (num_alerts) {
			var label = (num_alerts == 1) ? config.ui.labels.header_alert_one : config.ui.labels.header_alert_many;
			this.$alertCounter.show().html( `<i class="mdi mdi-bell-ring-outline"></i><span><b>${commify(num_alerts)}<span class="sm_hide">&nbsp;${encode_entities(label)}</span></b></span>` );
		}
		else {
			this.$alertCounter.hide();
		}
	},
	
	updateJobCounter: function() {
		// update job counter
		var num_jobs = num_keys( this.activeJobs || {} );
		var num_pending = this.numQueuedJobs || 0;
		
		// show delayed jobs as pending, to reduce confusion over things like "precision" mode
		var num_delayed = Object.values(this.activeJobs).filter( function(job) { return job.state == 'start_delay'; } ).length;
		if (num_delayed) {
			num_pending += num_delayed;
			num_jobs -= num_delayed;
		}
		
		// augment with internal job count
		num_jobs += app.isAdmin() ? 
			Object.values(this.internalJobs).filter( function(job) { return !job.quiet; } ).length : 
			Object.values(this.internalJobs).filter( function(job) { return job.username && (job.usernane == app.username) && !job.quiet; } ).length;
		
		if (num_jobs) {
			var job_label = (num_jobs == 1) ? config.ui.labels.header_job_one : config.ui.labels.header_job_many;
			this.$jobCounter.show().html( `<i class="mdi mdi-run-fast"></i><span><b>${commify(num_jobs)}<span class="sm_hide">&nbsp;${encode_entities(job_label)}</span></b></span>` );
		}
		else {
			this.$jobCounter.hide();
		}
		
		// show queued job count as separate widget (but only if user is not limited)
		if (num_pending && !this.isCategoryLimited() && !this.isGroupLimited()) {
			var pending_label = config.ui.labels.header_pending;
			this.$pendingCounter.show().html( `<i class="mdi mdi-tray-full"></i><span><b>${commify(num_pending)}<span class="sm_hide">&nbsp;${encode_entities(pending_label)}</span></b></span>` );
		}
		else {
			this.$pendingCounter.hide();
		}
	},
	
	updateHeaderClock: function() {
		// redraw header clock (called every 1s by server status update)
		if (this.state.scheduler.enabled) {
			this.$headerClock.html( 
				'<i class="mdi mdi-clock-time-four-outline"></i><span>' + 
				app.formatDate(app.epoch, { hour: 'numeric', minute: '2-digit', second: '2-digit' }) + 
				'</span>' 
			);
			if (this.$headerClock.hasClass('red')) this.$headerClock.removeClass('red');
		}
		else {
			this.$headerClock.html( `<i class="mdi mdi-pause-circle"></i><span><b>${config.ui.labels.scheduler_paused}</b></span>` );
			if (!this.$headerClock.hasClass('red')) this.$headerClock.addClass('red');
		}
	},
	
	openScheduleSelector: function() {
		// show scheduler toggler
		var self = this;
		
		SingleSelect.popupQuickMenu({
			elem: '#d_header_clock',
			title: config.ui.titles.select_header_scheduler,
			items: config.ui.menus.scheduler_menu_items,
			value: this.state.scheduler.enabled ? 'enabled' : 'disabled',
			
			callback: function(value) {
				var enabled = (value == 'enabled');
				if (enabled == self.state.scheduler.enabled) return;
				
				app.api.post( 'app/update_global_state', { 'scheduler.enabled': enabled }, function(resp) {
					self.state.scheduler.enabled = enabled;
					self.updateHeaderClock();
					self.showMessage('info', enabled ? config.ui.messages.scheduler_resumed : config.ui.messages.scheduler_paused, 8);
				} ); // api.post
			} // callback
		}); // popupQuickMenu
	},
	
	openThemeSelector: function() {
		// show light/dark/auto theme selector
		var items = [...config.ui.menus.theme_menu_items];
		
		// Append configured scenes without changing the catalog.
		app.scenes.forEach( function(scene, idx) {
			if (idx == 0) items.push({ ...scene, group: config.ui.menu_bits.theme_scenes });
			else items.push(scene);
		} );
		
		var value = this.getPref('scene') || '';
		if (!find_object( app.scenes, { id: value } )) {
			value = this.getPref('theme') || 'auto';
		}
		
		SingleSelect.popupQuickMenu({
			elem: '#d_theme_ctrl',
			title: config.ui.titles.select_header_theme,
			items: items,
			value: value,
			
			callback: function(value) {
				app.clearScene();
				
				if (find_object( app.scenes, { id: value } )) {
					// custom scene
					app.setScene(value);
				}
				else if (value.match(/^(light|dark|auto)$/)) {
					// standard theme
					app.setTheme(value);
				}
			} // callback
		}); // popupQuickMenu
	},
	
	setScene(id) {
		// set custom scene
		var scene = find_object( this.scenes, { id: id } );
		if (!scene) return;
		
		this.scene = scene;
		$('body').addClass( 'scene_' + scene.id );
		
		this.setPref('scene', scene.id);
		
		// scenes may be locked to light/dark theme
		if (scene.theme) this.setTheme(scene.theme);
	},
	
	clearScene() {
		// clear custom scene
		if (!this.scene) return;
		
		this.setPref('scene', '');
		
		$('body').removeClass( 'scene_' + this.scene.id );
		delete this.scene;
	},
	
	qsKeyDown: function(elem, event) {
		// capture enter key in header search
		if ((event.keyCode == 13) && elem.value.length) {
			event.preventDefault();
			$P().doQuickSearch( elem.value );
			elem.value = '';
		}
	},
	
	doMySettings: function() {
		// jump to the MySettings page
		Nav.go('MySettings');
	},
	
	initSidebarTabs: function() {
		// setup dynamic tabs
		$('.sidebar .section .section_item').addClass('enabled').show();
		if (!this.hasAnyPrivilege('create_categories', 'edit_categories', 'delete_categories')) $('#tab_Categories').removeClass('enabled').hide();
		if (!this.hasAnyPrivilege('create_tags', 'edit_tags', 'delete_tags')) $('#tab_Tags').removeClass('enabled').hide();
		if (!this.hasAnyPrivilege('create_buckets', 'edit_buckets', 'delete_buckets')) $('#tab_Buckets').removeClass('enabled').hide();
		
		// admin section
		if (!this.hasAnyPrivilege('create_alerts', 'edit_alerts', 'delete_alerts')) $('#tab_AlertSetup').removeClass('enabled').hide();
		if (!this.hasAnyPrivilege('create_channels', 'edit_channels', 'delete_channels')) $('#tab_Channels').removeClass('enabled').hide();
		if (!this.hasAnyPrivilege('create_monitors', 'edit_monitors', 'delete_monitors')) $('#tab_Monitors').removeClass('enabled').hide();
		if (!this.hasAnyPrivilege('create_plugins', 'edit_plugins', 'delete_plugins')) $('#tab_Plugins').removeClass('enabled').hide();
		if (!this.hasAnyPrivilege('create_web_hooks', 'edit_web_hooks', 'delete_web_hooks')) $('#tab_WebHooks').removeClass('enabled').hide();
		
		if (!this.isAdmin()) {
			$('#tab_ActivityLog').removeClass('enabled').hide();
			$('#tab_APIKeys').removeClass('enabled').hide();
			$('#tab_Masters').removeClass('enabled').hide();
			$('#tab_Secrets').removeClass('enabled').hide();
			$('#tab_System').removeClass('enabled').hide();
			$('#tab_Users').removeClass('enabled').hide();
			$('#tab_Roles').removeClass('enabled').hide();
			$('#tab_Marketplace').removeClass('enabled').hide();
			$('#tab_Config').removeClass('enabled').hide();
			$('#tab_LogViewer').removeClass('enabled').hide();
			$('#tab_Conductors').removeClass('enabled').hide();
		}
		
		// apply user preferences for sidebar sections
		var user_sections = app.user.sidebar || config.ui.sidebar_sections.map( section => section.id );
		var hidden_sections = config.hide_sidebar_sections || [];
		
		config.ui.sidebar_sections.forEach( function(section) {
			var $sect = $('.sidebar .sbs_' + section.id);
			if (user_sections.includes(section.id) && !hidden_sections.includes(section.id)) $sect.show();
			else $sect.removeClass('enabled').hide();
			
			// section label
			$('div.sidebar div.section_title.sbs_' + section.id + ' > span').html( section.title );
		} );
		
		// sidebar item labels
		for (var key in config.ui.sidebar_item_labels) {
			var label = config.ui.sidebar_item_labels[key];
			$('div.sidebar #tab_' + key + ' > span').html( label );
		}
		
		// shortcuts
		if (!this.hasPrivilege('create_tickets')) $('#tab_NewTicket').removeClass('enabled').hide();
		if (!this.hasPrivilege('create_events')) $('#tab_NewEvent').removeClass('enabled').hide();
		if (!this.hasPrivilege('create_events')) $('#tab_NewWorkflow').removeClass('enabled').hide();
		if (!this.hasPrivilege('add_servers')) $('#tab_NewServer').removeClass('enabled').hide();
		
		// possibly hide entire admin section
		if ($('#d_sidebar_admin_group > .section > .section_item.enabled').length && user_sections.includes('admin')) {
			$('#d_sidebar_admin_group').show();
		}
		else {
			$('#d_sidebar_admin_group').hide();
		}
		
		// possibly hide entire shortcuts section if all items are hidden
		if ($('.sidebar > .section.sbs_shortcuts > .section_item.enabled').length && user_sections.includes('shortcuts')) {
			$('.sidebar > .section_title.sbs_shortcuts, .sidebar > .section.sbs_shortcuts').show();
		}
		else {
			$('.sidebar > .section_title.sbs_shortcuts, .sidebar > .section.sbs_shortcuts').hide();
		}
		
		// add hint to body tag for admin UI hints
		if (this.isAdmin()) $('body').addClass('admin');
		else $('body').removeClass('admin');
		
		// user searches
		var $job_section = $('#d_section_my_job_searches').empty();
		var job_searches = (this.user.searches || []).filter( function(search) { return !!search.uri.match(/^Search/); } );
		
		if (job_searches.length) {
			job_searches.sort( function(a, b) {
				return a.name.localeCompare( b.name );
			} );
			job_searches.forEach( function(search) {
				var icon = search.icon || '';
				if (!icon) icon = 'magnify';
				
				var $search = $('<a></a>')
					.attr('href', '#' + search.uri)
					.addClass('section_item')
					.html( '<i class="mdi mdi-' + icon + '">&nbsp;</i>' + search.name );
				$job_section.append( $search );
			} );
		}
		// else {
		// 	$job_section.append( '<div class="section_item disabled">(None found)</div>' );
		// }
		
		var $ticket_section = $('#d_section_my_ticket_searches').empty();
		var ticket_searches = (this.user.searches || []).filter( function(search) { return !!search.uri.match(/^Tickets/); } );
		
		if (ticket_searches.length) {
			ticket_searches.sort( function(a, b) {
				return a.name.localeCompare( b.name );
			} );
			ticket_searches.forEach( function(search) {
				var icon = search.icon || '';
				if (!icon) icon = 'text-box-search-outline';
				
				var cached_value = "";
				if (search.uri in app.ticketCountCache) cached_value = app.ticketCountCache[search.uri];
				
				var $search = $('<a></a>')
					.attr('href', '#' + search.uri)
					.addClass('section_item')
					.html( `<i class="mdi mdi-${icon}">&nbsp;</i><span class="sbs_ticket_search_label">${search.name}</span><span class="sbs_ticket_search_count">${search.count ? cached_value : ''}</span>` );
				
				// Reuse category colors for cached non-zero results, including presets with hidden counts.
				if (search.color && cached_value) {
					$search.children('i.mdi, .sbs_ticket_search_label').addClass('cat_' + search.color);
					$search.children('.sbs_ticket_search_count').addClass('clr_' + search.color);
				}
				$ticket_section.append( $search );
			} );
		}
		// else {
		// 	$ticket_section.append( '<div class="section_item disabled">(None found)</div>' );
		// }
		
		// calling this again to recalculate sidebar expandable group heights, for animation toggle thing
		setTimeout( function() { app.page_manager.initSidebar(); }, 1 );
		
		// add ticket preset counts
		setTimeout( function() { $P('Tickets').updateAllPresetCounts(); }, 100 );
	},
	
	getSearchPresetTab: function(uri) {
		// Compare the raw link target so URI punctuation is treated as text.
		var href = '#' + uri;
		return $('#d_section_my_job_searches > a.section_item, #d_section_my_ticket_searches > a.section_item').filter( function() {
			return this.getAttribute('href') === href;
		} ).first();
	},
	
	highlightSearchPreset: function(uri) {
		// Highlight the preset and expand its sidebar group, if present.
		var $tab = this.getSearchPresetTab(uri);
		$('.sidebar .section_item').removeClass('active').addClass('inactive');
		$tab.removeClass('inactive').addClass('active');
		
		var $sect = $tab.parent().prev();
		if ($sect.hasClass('section_title')) this.page_manager.expandSidebarGroup( $sect );
	},
	
	notifyUserNav: function(loc) {
		// called for each user page nav operation
		this.comm.sendCommand('user_nav', { loc });
	},
	
	setupDragDrop: function() {
		// setup drag n' drop file upload for import
		$(document).off('dragenter').on('dragenter', function(e) {
			$('body').addClass('dragover');
			e.preventDefault();
			e.stopPropagation();
			return false;
		})
		.off('dragover').on('dragover', function(e) {
			$('body').addClass('dragover');
			e.preventDefault();
			e.stopPropagation();
			return false;
		})
		.off('dragleave').on('dragleave', function(e) {
			$('body').removeClass('dragover');
			e.preventDefault();
			e.stopPropagation();
			return false;
		})
		.off('drop').on('drop', function(e) {
			$('body').removeClass('dragover');
			
			if (e.originalEvent.dataTransfer.files.length) {
				var files = e.originalEvent.dataTransfer.files;
				
				e.preventDefault();
				e.stopPropagation();
				
				// allow CodeEditor or Dialog to intercept drops first
				if (CodeEditor.active && CodeEditor.onDragDrop) {
					CodeEditor.onDragDrop( files );
				}
				else if (Dialog.active && Dialog.onDragDrop) {
					Dialog.onDragDrop( files );
				}
				else if (app.page_manager && app.page_manager.current_page_id) {
					// followed by the current page itself
					var page = app.page_manager.find(app.page_manager.current_page_id);
					if (page && page.onDragDrop) page.onDragDrop( files );
					else if (page && page.doPrepImportFile) page.doPrepImportFile( files[0] );
				}
				
				return false;
			}
		});
	},
	
	applyUserRoles() {
		// apply user roles to augment client priv set
		// also do the same for user categories and user groups
		// (these are only for UI hints -- they are enforced server-side)
		var privs = deep_copy_object( this.origUser.privileges || {} );
		var cats = deep_copy_object( this.origUser.categories || [] );
		var cgrps = deep_copy_object( this.origUser.groups || [] );
		
		(this.user.roles || []).forEach( function(role_id) {
			var role = find_object( app.roles, { id: role_id } );
			if (!role) return; // deleted role
			if (!role.enabled) return; // disabled role
			
			merge_hash_into( privs, role.privileges );
			cats = cats.concat( role.categories || [] );
			cgrps = cgrps.concat( role.groups || [] );
		} );
		
		this.user.privileges = privs;
		this.user.categories = [...new Set(cats)]; // remove dupes
		this.user.groups = [...new Set(cgrps)]; // remove dupes
	},
	
	startLazyVersionChecks() {
		// lazily check versions for conductors, servers, and optionally marketplace plugins
		// highlight sidebar sections for outdated entities
		if (config.outdated_badges === false) return;
		
		setTimeout( this.checkConductorVersions.bind(this), 500 );
		setTimeout( this.checkServerVersions.bind(this), 1000 );
		setTimeout( this.checkPluginVersions.bind(this), 1500 );
	},
	
	checkConductorVersions() {
		// check all conductor versions to see if any are out of date
		var self = this;
		if (config.outdated_badges === false) return;
		if (!this.isAdmin()) return;
		
		// fetch data if needed
		if (!this.latestMasterVersion) {
			this.api.get( 'app/get_master_releases', {}, function(resp) {
				// releases[0] is always `latest` (unless airgapped), releases[1] is the latest version
				if (resp && resp.releases && resp.releases[1]) {
					self.latestMasterVersion = resp.releases[1];
					self.checkConductorVersions();
				}
			}, 
			function(resp) {
				// ignore errors for this
			});
			return;
		}
		
		var latest_int = get_int_version( this.latestMasterVersion.replace(/^v/, '') );
		var masters = Object.values( app.masters );
		var is_outdated = false;
		
		masters.forEach( function(item) {
			if (!item.version || !item.online) return;
			if (is_outdated) return;
			
			var master_int = get_int_version( item.version );
			if (master_int < latest_int) {
				// outdated!
				is_outdated = true;
			}
		} );
		
		$('#tab_Conductors').toggleClass( 'outdated', is_outdated ).attr( 'title', is_outdated ? config.ui.tooltips.outdated_conductors : null );
		
		if (is_outdated && !$('#tab_Conductors > i.section_badge').length) {
			$('#tab_Conductors').append( `<i class="mdi mdi-alert-rhombus-outline section_badge"></i>` );
		}
	},
	
	checkServerVersions() {
		// check all server versions to see if any are out of date
		var self = this;
		if (config.outdated_badges === false) return;
		if (!this.isAdmin()) return;
		
		// fetch data if needed
		if (!this.latestSatVersion) {
			this.api.get( 'app/get_satellite_releases', {}, function(resp) {
				// releases[0] is always `latest` (unless airgapped), releases[1] is the latest version
				if (resp && resp.releases && resp.releases[1]) {
					self.latestSatVersion = resp.releases[1];
					self.checkServerVersions();
				}
			}, 
			function(resp) {
				// ignore error for this
			});
			return;
		}
		
		var latest_int = get_int_version( this.latestSatVersion.replace(/^v/, '') );
		var servers = Object.values(app.servers);
		var is_outdated = false;
		
		servers.forEach( function(server) {
			if (!server.info || !server.info.satellite) return;
			if (is_outdated) return;
			
			var server_int = get_int_version( server.info.satellite );
			if (server_int < latest_int) {
				// outdated!
				is_outdated = true;
			}
		} );
		
		$('#tab_Servers').toggleClass( 'outdated', is_outdated ).attr( 'title', is_outdated ? config.ui.tooltips.outdated_servers : null );
		
		if (is_outdated && !$('#tab_Servers > i.section_badge').length) {
			$('#tab_Servers').append( `<i class="mdi mdi-alert-rhombus-outline section_badge"></i>` );
		}
	},
	
	checkPluginVersions() {
		// check all installed marketplace plugins to see if any are out of date
		var self = this;
		if (config.outdated_badges === false) return;
		if (!this.isAdmin()) return;
		
		// fetch data if needed
		if (!this.marketRows) {
			this.api.get( 'app/marketplace', {}, function(resp) {
				if (resp && resp.rows && resp.rows.length) {
					self.marketRows = resp.rows;
					self.checkPluginVersions();
				}
			}, 
			function(resp) {
				// ignore errors for this
			});
			return;
		}
		
		var is_outdated = false;
		
		app.plugins.concat( app.extensions ).forEach( function(plugin) {
			if (is_outdated) return;
			if (!plugin.marketplace || !plugin.marketplace.id) return;
			
			var meta = find_object( self.marketRows, { id: plugin.marketplace.id } );
			if (!meta) return;
			
			var installed_int = get_int_version( plugin.marketplace.version );
			var market_latest_int = get_int_version( meta.versions[0] );
			if (installed_int < market_latest_int) is_outdated = true;
		} );
		
		$('#tab_Marketplace').toggleClass( 'outdated', is_outdated ).attr( 'title', is_outdated ? config.ui.tooltips.outdated_plugins : null );
		
		if (is_outdated && !$('#tab_Marketplace > i.section_badge').length) {
			$('#tab_Marketplace').append( `<i class="mdi mdi-alert-rhombus-outline section_badge"></i>` );
		}
	},
	
	doUserLogin: function(resp) {
		// user login, called from login page, or session recover
		// overriding this from base.js
		delete resp.code;
		
		for (var key in resp) {
			this[key] = resp[key];
		}
		
		this.setPref('username', resp.username);
		
		// keep pristine copy of user, for applying roles
		this.origUser = deep_copy_object(this.user);
		
		this.applyUserRoles();
		this.presortTables();
		this.updateHeaderInfo();
		this.setupDragDrop();
		this.pruneData();
		this.updateAccessibility();
		this.startLazyVersionChecks();
		
		// login resp should have epoch, so track delta from it
		this.serverPerfStart = performance.now();
		
		// websocket connect
		this.comm.init();
	},
	
	doConfirmLogout() {
		// ask user if they are sure
		var self = this;
		var msg = config.ui.messages.logout_confirm;
		
		Dialog.confirmDanger( config.ui.titles.log_out, msg, ['power-standby', config.ui.buttons.logout], function(result) {
			if (!result) return;
			app.clearError();
			self.doUserLogout();
		} ); // confirm
	},
	
	doUserLogout: function(bad_cookie) {
		// log user out and redirect to login screen
		var self = this;
		
		if (!bad_cookie) {
			// user explicitly logging out
			Dialog.showProgress(1.0, config.ui.progress.logout);
			this.setPref('username', '');
		}
		
		this.api.post( 'user/logout', {}, function(resp) {
			delete self.user;
			delete self.username;
			delete self.user_info;
			delete self.navAfterLogin;
			
			self.setPref('username', '');
			$('#d_header_user_container').html( '' );
			$(document).off('dragenter').off('dragover').off('dragleave').off('drop');
			
			// kill websocket
			self.comm.disconnect();
			
			if (resp.redirect) {
				Debug.trace('nav', "Redirecting for external logout: " + resp.redirect);
				location.href = resp.redirect;
				return;
			}
			
			Dialog.hideProgress();
			
			Debug.trace('nav', "User session cookie was deleted, redirecting to login page");
			Dialog.hideProgress();
			Nav.go('Login');
			
			setTimeout( function() {
				if (bad_cookie) self.showMessage('error', config.ui.messages.session_expired);
				else self.showMessage('success', config.ui.messages.logout_success);
			}, 150 );
			
			$('#d_sidebar_admin_group').hide();
			$('body').removeClass('admin');
		} );
	},
	
	get_password_toggle_html: function() {
		// get html for a password toggle control
		return `<div class="form_suffix_icon mdi mdi-eye-off-outline" title="${encode_attrib_entities(config.ui.tooltips.show_password)}" onClick="app.toggle_password_field(this)"></div>`;
	},
	
	toggle_password_field: function(elem) {
		// toggle password field visible / masked
		var $elem = $(elem);
		var $field = $elem.closest('.form_row').find('input');
		if ($field.attr('type') == 'password') {
			$field.attr('type', 'text');
			$elem.removeClass().addClass('form_suffix_icon mdi mdi-eye-outline').attr('title', config.ui.tooltips.hide_password);
		}
		else {
			$field.attr('type', 'password');
			$elem.removeClass().addClass('form_suffix_icon mdi mdi-eye-off-outline').attr('title', config.ui.tooltips.show_password);
		}
	},
	
	formatHostname: function(hostname) {
		// format hostname for display
		return hostname.replace( this.hostnameStrip, '' );
	},
	
	formatIPAddress: function(ip) {
		// format ip for display
		return ip.replace( this.ipAddressStrip, '' );
	},
	
	onScroll: function() {
		// called immediately while scrolling
		if (app.page_manager && app.page_manager.current_page_id) {
			var page = app.page_manager.find(app.page_manager.current_page_id);
			if (page && page.onScroll) page.onScroll();
		}
	},
	
	onScrollDelay: function() {
		// called every so often while scrolling
		if (app.page_manager && app.page_manager.current_page_id) {
			var page = app.page_manager.find(app.page_manager.current_page_id);
			if (page && page.onScrollDelay) page.onScrollDelay();
			if (page && page.updateBoxButtonFloaterState) page.updateBoxButtonFloaterState();
		}
	},
	
	onVisibility() {
		// document was hidden or shown
		Debug.trace( 'page', "Document is now: " + document.visibilityState );
		if (app.page_manager && app.page_manager.current_page_id) {
			var page = app.page_manager.find(app.page_manager.current_page_id);
			if (page && page.onVisibility) page.onVisibility( !document.hidden );
		}
	},
	
	getDateOptions(opts = {}) {
		// get combined date/time options with user locale settings
		var user = this.user;
		var ropts = Intl.DateTimeFormat().resolvedOptions();
		
		// Parse scripts and extensions correctly, and infer a region if the browser omits it.
		var locale = new Intl.Locale(ropts.locale);
		var reg = user.region || locale.region || locale.maximize().region;
		
		// Keep language and region preferences independent, preserving the detected locale when automatic.
		locale = new Intl.Locale(user.language || locale.toString(), { region: reg });
		
		if (opts.locale === false) delete opts.locale;
		else if (!opts.locale) opts.locale = locale.toString();
		
		if (opts.timeZone === false) delete opts.timeZone;
		else if (!opts.timeZone) opts.timeZone = user.timezone || ropts.timeZone;
		
		if (opts.numberingSystem === false) delete opts.numberingSystem;
		else if (!opts.numberingSystem) opts.numberingSystem = user.num_format || ropts.numberingSystem;
		
		if (opts.hourCycle === false) delete opts.hourCycle;
		else if (!opts.hourCycle) opts.hourCycle = user.hour_cycle;
		
		if (!opts.second) delete opts.second;
		else {
			// has seconds -- does user want milliseconds too?
			if (user.milliseconds) opts.fractionalSecondDigits = 3;
			else delete opts.fractionalSecondDigits;
		}
		
		return opts;
	},
	
	formatDate(epoch, opts) {
		// format date and/or time according to user locale settings
		opts = this.getDateOptions(opts);
		return (new Date( epoch * 1000 )).toLocaleString( opts.locale, opts );
	},
	
	formatDisplayNumber(value, opts = {}) {
		// Use the same locale and numbering system as durations and byte quantities.
		var { locale, numberingSystem } = get_display_unit_formats();
		return (new Intl.NumberFormat(locale, { numberingSystem, ...opts })).format(value);
	},
	
	formatDateRange(start, end, opts) {
		// format date range based on user locale settings
		// start and end should both be epoch seconds
		if (!opts) opts = { dateStyle: 'long', timeStyle: 'short' };
		opts = this.getDateOptions(opts);
		var formatter = new Intl.DateTimeFormat(opts.locale, opts);
		return formatter.formatRange( new Date(start * 1000), new Date(end * 1000) );
	},
	
	pruneData: function() {
		// prune data affected by user privs
		this.pruneActiveJobs();
	},
	
	pruneActiveJobs: function() {
		// remove active jobs that the user should not see
		if (!this.activeJobs) return;
		
		for (var id in this.activeJobs) {
			var job = this.activeJobs[id];
			if (job.invisible && (!this.isAdmin() || !this.user.admin_show_invisibles)) {
				delete this.activeJobs[id];
			}
		}
	},
	
	isCategoryLimited: function() {
		// return true if user is limited to specific categories, false otherwise
		if (this.isAdmin()) return false;
		return ( app.user && app.user.categories && app.user.categories.length );
	},
	
	isGroupLimited: function() {
		// return true if user is limited to specific server groups, false otherwise
		if (this.isAdmin()) return false;
		return ( app.user && app.user.groups && app.user.groups.length );
	},
	
	isUserLimited() {
		// return true if user is category or group limited
		return this.isCategoryLimited() || this.isGroupLimited();
	},
	
	hasCategoryAccess: function(cat_id) {
		// check if user has access to specific category
		if (!app.user || !app.user.privileges) return false;
		if (app.user.privileges.admin) return true;
		if (!this.isCategoryLimited()) return true;
		return app.user.categories.includes(cat_id);
	},
	
	hasGroupAccessAny: function(targets) {
		// check if user has access to any targets
		if (!this.isGroupLimited()) return true;
		for (var idx = 0, len = targets.length; idx < len; idx++) {
			if (this.hasGroupAccess(targets[idx])) return true;
		}
		return false;
	},
	
	hasGroupAccess: function(grp_id) {
		// check if user has access to specific server group
		if (!app.user || !app.user.privileges) return false;
		if (app.user.privileges.admin) return true;
		if (!this.isGroupLimited()) return true;
		return app.user.groups.includes(grp_id);
	},
	
	hasPrivilege: function(priv_id) {
		// check if user has privilege
		if (!app.user || !app.user.privileges) return false;
		if (app.user.privileges.admin) return true;
		return( !!app.user.privileges[priv_id] );
	},
	
	hasAnyPrivilege(...privs) {
		// check if user has any priv in list
		if (!app.user || !app.user.privileges) return false;
		if (app.user.privileges.admin) return true;
		return !!privs.filter( (priv_id) => this.hasPrivilege(priv_id) ).length;
	},
	
	requirePrivilege: function(priv_id) {
		// check if user has priv, show error toast if not
		var priv = find_object( config.ui.privilege_list, { id: priv_id } ) || { title: priv_id };
		if (!this.hasPrivilege(priv_id)) return this.doError('privilege_required', { privilege: priv.title });
		return true;
	},
	
	includesAny: function(haystack, needles) {
		// return true if haystack contains any needles, false otherwise
		for (var idx = 0, len = needles.length; idx < len; idx++) {
			if (haystack.includes(needles[idx])) return true;
		}
		return false;
	},
	
	includesAll: function(haystack, needles) {
		// return true if haystack contains ALL needles, false otherwise
		for (var idx = 0, len = needles.length; idx < len; idx++) {
			if (!haystack.includes(needles[idx])) return false;
		}
		return true;
	},
	
	getLastDayInMonth: function(year, month) {
		// compute the last day in the month, and cache in RAM
		var cache_key = '' + year + '/' + month;
		if (cache_key in this.lastMonthDayCache) return this.lastMonthDayCache[cache_key];
		
		var last_day = new Date(year, month, 0).getDate();
		this.lastMonthDayCache[cache_key] = last_day;
		
		return last_day;
	},
	
	getLangFromBinary(bin) {
		// sniff language from binary path, e.g. `/bin/sh`
		var cmd = basename( bin.trim() ).replace(/\s+.+$/, '').replace(/\d+$/, '');
		switch (cmd) {
			case 'sh':
			case 'csh':
			case 'ksh':
			case 'tcsh':
			case 'fish':
			case 'zsh':
			case 'bash':
				cmd = 'shell';
			break;
			
			case 'node':
			case 'deno':
			case 'bun':
				cmd = 'javascript';
			break;
			
			case 'pwsh':
				cmd = 'powershell';
			break;
		}
		return hljs.listLanguages().includes(cmd) ? cmd : null;
	},
	
	detectHighlightFormat: function(text, formats) {
		// auto-detect format using hljs
		var results = null;
		if (formats && (typeof(formats) == 'string')) formats = [formats];
		
		// perform our own JSON-detection, because hljs gets it wrong
		if ((!formats || formats.includes('json')) && text.match(/^\s*\{[\S\s]+\}\s*$/)) return 'json';
		
		// check for shebang, and honor that above hljs
		if (text.match(/^\#\!(\/\S+)/)) {
			var shebang = RegExp.$1;
			var lang = this.getLangFromBinary(shebang);
			if (lang && (!formats || formats.includes(lang))) return lang;
		}
		
		// highlighted code or markup (auto-detect format)
		try { results = hljs.highlightAuto( text, formats ); }
		catch (err) {
			// fallback to monospace with no hightlight
			results = null;
		}
		
		return (results && results.language) ? results.language : null;
	},
	
	detectCodemirrorMode: function(text) {
		// detect format specifically for codemirror
		var lang = this.detectHighlightFormat( text, Object.keys(this.cmLangMap) );
		if (!lang) return null;
		
		return this.cmLangMap[lang];
	},
	
	getCodemirrorModeFromBinary(bin) {
		// try to guess codemirror mode from binary (e.g. `/bin/sh`)
		var cmd = this.getLangFromBinary(bin);
		if (!cmd) return null;
		
		return this.cmLangMap[cmd] || null;
	},
	
	getCodemirrorTheme: function() {
		// get appropriate theme for cm, based on xyops theme
		return this.cmThemeMap[ this.getTheme() ];
	},
	
	highlightAuto: function(text, formats) {
		var results = '';
		if (formats && (typeof(formats) == 'string')) formats = [formats];
		
		// perform our own JSON-detection, because hljs gets it wrong
		if (!formats && text.match(/^\s*\{[\S\s]+\}\s*$/)) formats = ['json'];
		
		// highlighted code or markup (auto-detect format)
		try { results = hljs.highlightAuto( text, formats ); }
		catch (err) {
			// fallback to monospace with no hightlight
			results = { value: encode_entities(text) };
		}
		
		return results.value;
	},
	
	setupNotifications() {
		// setup system-level notifications, if the user has requested it
		if (!this.user.notifications) return; // nope
		if (!("Notification" in window)) return; // nope
		if (!this.secure) return; // nope
		
		if (Notification.permission === "granted") {
			Debug.trace( 'system', "Notification permissions already granted" );
		}
		else if (Notification.permission !== "denied") {
			Debug.trace( 'system', "Asking user for notification permissions..." );
			
			Notification.requestPermission().then(permission => {
				if (permission === "granted") Debug.trace( 'system', "User granted notification permissions." );
				else app.showMessage('warning', config.ui.messages.notification_denied);
			});
		}
		else {
			app.showMessage('warning', config.ui.messages.notification_denied);
		}
	},
	
	showChannelMessage(args) {
		// show special message for channel
		// { channel, message, lifetime, loc, sound }
		var channel = find_object( app.channels, { id: args.channel } ) || { icon: 'bullhorn-outline', title: config.ui.labels.unknown_channel };
		var html = '<b>' + channel.title + '</b><br>' + args.message;
		
		Debug.trace("Displaying channel message", args);
		
		this.toast({
			type: 'channel', 
			icon: channel.icon || 'bullhorn-outline', 
			msg: html,
			lifetime: args.lifetime || 0, 
			// loc: args.loc || '' 
		});
		
		if (args.sound) this.playSound(args.sound);
		
		// optional system-level notification
		if (this.user.notifications && (Notification.permission === "granted")) {
			var note = new Notification( config.name + ": " + channel.title, {
				body: args.message.replace(/<.+?>/g, ''),
				icon: '/images/logo-256.png',
				tag: 'xyops-channel',
				renotify: true,
				requireInteraction: true
			} );
			
			if (args.loc) note.onclick = function(event) {
				Nav.go( args.loc );
			};
		}
	},
	
	initAudio() {
		// initialize audio and unlock ability to play background sounds
		var AudioContext = window.AudioContext || window.webkitAudioContext;
		var context = new AudioContext();
		var allowed = false;
		
		var unlockAudioContext = function() {
			if (allowed) return;
			
			// create a short silent sound
			var buffer = context.createBuffer(1, 1, 22050);
			var source = context.createBufferSource();
			source.buffer = buffer;
			source.connect(context.destination);
			source.start(0);
			
			if (context.state === 'suspended') {
				context.resume().then(() => {
					allowed = true;
					Debug.trace( 'audio', 'Audio context unlocked (via Web Audio API)');
				});
			} else {
				allowed = true;
				Debug.trace( 'audio', 'Audio context unlocked (via Web Audio API)');
			}
		};
		
		['pointerdown', 'keydown'].forEach(eventType => {
			document.addEventListener(eventType, unlockAudioContext, { once: true, capture: true });
		});
	},
	
	playSound(name, preview) {
		// play sound, load if needed
		if (!app.user.volume && !preview) return;
		var track = this.tracks[name];
		var volume = (preview || app.user.volume || 0) / 10;
		
		if (track) {
			// track already loaded, replay
			Debug.trace( 'audio', "Replaying loaded sound: " + name);
			track.volume = volume;
			if (!track.paused) track.currentTime = 0;
			else track.play();
		}
		else {
			// new track, load and play
			Debug.trace( 'audio', "Loading and playing sound: " + name);
			track = new Audio();
			
			track.autoplay = true;
			track.loop = false;
			track.preload = 'auto';
			track.volume = volume;
			track.muted = false;
			track.onerror = function(err) { console.error("Failed to load sound: " + name, err); };
			track.src = 'sounds/' + name;
			
			this.tracks[name] = track;
		}
	},
	
	confetti(args) {
		// augment confetti with origin element (optional)
		if (!this.user?.effects) return;
		if (!args) args = {};
		
		if (args.origin && args.origin.jquery) args.origin = args.origin.get(0);
		if (args.origin && args.origin.getBoundingClientRect) {
			// center confetti emitter on selected DOM element
			var rect = args.origin.getBoundingClientRect();
			var x = (rect.left + (rect.width / 2)) / window.innerWidth;
			var y = (rect.top + (rect.height / 2)) / window.innerHeight;
			args.origin = { x, y };
		}
		
		confetti(args);
	},
	
	getApproxServerTime() {
		// get approximate server time based on last tick epoch + cient-side performance counter
		if (!this.epoch) return hires_time_now(); // fallback to client-side time
		if (!this.serverPerfStart) return app.epoch; // 2nd fallback to last server tick
		return this.epoch + ((performance.now() - this.serverPerfStart) / 1000);
	},
	
	buttonize: function($cont, sel) {
		// add aria roles and keyboard handlers to all buttons inside container
		if (!sel) sel = '.button, .form_suffix_icon';
		$cont.find(sel).attr({ role: 'button', tabindex: '0', onkeypress: 'app.buttonKey(this,event)' });
		
		// also menuize plugin / event params
		var $param_editor_cont = ($cont.hasClass('plugin_param_editor_cont') || $cont.hasClass('info_fieldset')) ? $cont : $cont.find('div.plugin_param_editor_cont');
		if ($param_editor_cont.length) {
			SingleSelect.init( $param_editor_cont.find('select:not([multiple])') );
			MultiSelect.init( $param_editor_cont.find('select[multiple]') );
		}
	},
	
	initAccessibility() {
		// initialize accessibility subsystem
		var rmQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
		this.sysReducedMotion = rmQuery.matches;
		
		rmQuery.addEventListener('change', function(event) {
			app.sysReducedMotion = event.matches;
			app.updateAccessibility();
		});
		
		// we need multiple queries for contrast
		var conHighQuery = window.matchMedia('(prefers-contrast: high)');
		var conLowQuery = window.matchMedia('(prefers-contrast: low)');
		this.sysContrast = (conHighQuery.matches ? 'high' : (conLowQuery.matches ? 'low' : 'normal'));
		
		var handleContrastChange = function() {
			app.sysContrast = (conHighQuery.matches ? 'high' : (conLowQuery.matches ? 'low' : 'normal'));
			app.updateAccessibility();
		};
		
		conHighQuery.addEventListener('change', handleContrastChange);
		conLowQuery.addEventListener('change', handleContrastChange);
		
		// add some base aria tags
		$('div.header').attr('role', 'banner');
		$('div.main').attr('role', 'main');
		$('div.sidebar').attr('role', 'complementary');
		$('#d_footer').attr('role', 'contentinfo');
	},
	
	updateAccessibility() {
		// update accessibility settings, after user login, user settings change or CSS event
		var $body = $('body');
		
		// motion setting
		if (this.reducedMotion()) $body.addClass('reduced'); else $body.removeClass('reduced');
		
		// contrast setting
		$body.removeClass(['highcon', 'lowcon']);
		var con = this.userContrast();
		if (con == 'high') $body.addClass('highcon');
		else if (con == 'low') $body.addClass('lowcon');
		
		// color accessibilty
		if (this.user.color_acc) $body.addClass('coloracc'); else $body.removeClass('coloracc');
		
		// flat appearance (missing preferences preserve the default shadows)
		if (this.user.flat_acc) $body.addClass('flatacc'); else $body.removeClass('flatacc');
		
		// privacy mode
		if (this.user.privacy_mode) $body.addClass('privacy'); else $body.removeClass('privacy');
		
		// apply toast placement and stack limits to the current notifications
		Toaster.update();
		
		// filters
		var filters = this.user.filters;
		if (!filters) return; // sanity
		
		if ((filters.brightness != 100) || (filters.contrast != 100) || (filters.hue != 0) || (filters.saturation != 100) || (filters.sepia != 0) || (filters.grayscale != 0)) {
			var filts = [];
			if (filters.brightness != 100) filts.push(`brightness(${filters.brightness}%)`);
			if (filters.contrast != 100) filts.push(`contrast(${filters.contrast}%)`);
			if (filters.hue != 0) filts.push(`hue-rotate(${filters.hue}deg)`);
			if (filters.saturation != 100) filts.push(`saturate(${filters.saturation}%)`);
			if (filters.sepia != 0) filts.push(`sepia(${filters.sepia}%)`);
			if (filters.grayscale != 0) filts.push(`grayscale(${filters.grayscale}%)`);
			$('#filter_overlay').css('backdropFilter', filts.join(' ')).show();
		}
		else {
			$('#filter_overlay').css('backdropFilter', 'none').hide();
		}
	},
	
	privacyMode() {
		// return true if user is in privacy mode, false otherwise
		return this.user.privacy_mode;
	},
	
	reducedMotion() {
		// return true if user prefers reduced motion, false otherwise
		if (this.user.motion == 'full') return false;
		else if (this.user.motion == 'reduced') return true;
		else return this.sysReducedMotion;
	},
	
	userContrast() {
		// return user contrast preference
		if (this.user.contrast == 'high') return 'high';
		else if (this.user.contrast == 'normal') return 'normal';
		else if (this.user.contrast == 'low') return 'low';
		else return this.sysContrast;
	},
	
	getCSSVar(key) {
		// get and cache CSS variable value (cleared on theme change)
		if (key in this.cssVarCache) return this.cssVarCache[key];
		var value = this.cssVarCache[key] = getComputedStyle(document.body).getPropertyValue(key).trim();
		return value;
	},
	
	scrollToBottom() {
		// scroll to bottom of page, but only if we aren't already there
		if (window.innerHeight + window.scrollY < document.documentElement.scrollHeight - 1) {
			window.scrollTo(0, document.documentElement.scrollHeight);
		}
	},
	
	onToastClick($toast, event) {
		// Respect the app's Effects and Reduced Motion preferences.
		if (!this.user?.effects || this.reducedMotion()) return;
		
		// Use a neutral color for channel messages and custom toast types.
		var color_var;
		switch ($toast.data('type')) {
			case 'info': color_var = '--blue'; break;
			case 'success': color_var = '--green'; break;
			case 'warning': color_var = '--yellow'; break;
			case 'error': color_var = '--red'; break;
			case 'critical': color_var = '--purple'; break;
			case 'suspended': color_var = '--orange'; break;
			default: color_var = '--gray'; break;
		}
		var color = new Color( this.getCSSVar(color_var) );
		
		// Use the click position in canvas coordinates, or center on the toast for non-pointer clicks.
		var origin = $toast;
		if (event?.detail > 0 && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
			origin = {
				x: event.clientX / document.documentElement.clientWidth,
				y: event.clientY / document.documentElement.clientHeight
			};
		}
		
		// A short, gravity-free burst keeps the dots close to the fading toast.
		this.confetti({
			origin: origin,
			colors: [ color.hex(), color.clone().mix('#FFFFFF', 0.5).hex() ],
			particleCount: 32,
			spread: 360,
			startVelocity: 9,
			decay: 0.86,
			gravity: 0,
			ticks: 22,
			// shapes: ['circle'],
			// flat: true,
			scalar: 0.65,
			zIndex: 1000
		});
	},
	
	onKeyDown(event) {
		// route hot key to page
		if (!this.page_manager || !this.page_manager.current_page_id) return;
		if (!event || !event.key || !event.key.match) return; // sanity
		
		var page_id = this.page_manager.current_page_id;
		var page = this.page_manager.find(page_id);
		if (!page || !page.div) return;
		
		var key_id = KeySelect.getKeyID(event);
		if (!key_id) return;
		
		var user_keys = (this.user && this.user.hot_keys) ? this.user.hot_keys : {};
		var page_keys = config.ui.hot_keys[ page_id ] || {};
		var page_args = page.args || {};
		
		// check page hot keys first
		for (var func in page_keys) {
			var key_def = page_keys[func];
			if (key_def.sub && (page_args.sub != key_def.sub)) continue;
			
			// see if user has overridden the key,
			// e.g. ServerHist-histNavNext: [Shift+ArrowRight]
			var user_key_id = page_id + '-' + func;
			if (user_keys[user_key_id]) key_def = { ...key_def, keys: user_keys[user_key_id] };
			
			if (key_def.keys.includes(key_id) && page[func]) {
				event.stopPropagation();
				event.preventDefault();
				if (event.repeat && !key_def.repeatable) return;
				Debug.trace('events', `${page_id} Page Hot Key Pressed: [${key_id}] → ${func} (${key_def.title})`);
				page[func].apply( page, key_def.args || [] );
				return;
			}
		}
		
		// check global hot keys here
		var global_keys = config.ui.hot_keys.Global || {};
		for (var func in global_keys) {
			var key_def = global_keys[func];
			
			// see if user has overridden the key,
			// e.g. global-clickSave: [Shift+KeyS]
			var user_key_id = 'Global-' + func;
			if (user_keys[user_key_id]) key_def = { ...key_def, keys: user_keys[user_key_id] };
			
			if (key_def.keys.includes(key_id) && app[func]) {
				event.stopPropagation();
				event.preventDefault();
				if (event.repeat && !key_def.repeatable) return;
				Debug.trace('events', `Global Hot Key Pressed: [${key_id}] → ${func} (${key_def.title})`);
				app[func]( page, event );
				return;
			}
		}
		
		// check event keyboard triggers
		if (!event.repeat) {
			var events = find_objects( app.events || [], { enabled: true } );
			
			for (var idx = 0, len = events.length; idx < len; idx++) {
				var triggers = find_objects( events[idx].triggers || [], { type: 'keyboard', enabled: true } );
				
				for (var idy = 0, ley = triggers.length; idy < ley; idy++) {
					var trigger = triggers[idy];
					
					if (trigger.keys.includes(key_id)) {
						event.stopPropagation();
						event.preventDefault();
						Debug.trace('events', `Event Hot Key Pressed: [${key_id}] → ${events[idx].title} (${events[idx].id})`);
						this.runEventFromKeyboard(events[idx], trigger);
						return;
					}
				} // idy loop
			} // idx loop
		} // no repeat
	},
	
	runEventFromKeyboard(event, trigger) {
		// run event from keyboard shortcut
		var self = this;
		var job = deep_copy_object(event);
		
		// add params from trigger
		if (!job.params) job.params = {};
		merge_hash_into( job.params, trigger.params || {} );
		
		// add tags from trigger
		if (trigger.tags && trigger.tags.length) {
			job.tags = deep_copy_object( trigger.tags );
		}
		
		app.api.post( 'app/run_event', job, function(resp) {
			// jump immediately to live job details page
			app.showMessage('success', substitute(config.ui.messages.keyboard_job_started, { title: event.title }));
			if (trigger.watch) Nav.go('Job?id=' + resp.id);
		} ); // api.post
	},
	
	clickSearchNavPrev(page, event) {
		// global hot key: click search prev
		page.div.find('#btn_nav_prev').click();
	},
	
	clickSearchNavNext(page, event) {
		// global hot key: click search next
		page.div.find('#btn_nav_next').click();
	},
	
	clickNewButton(page, event) {
		// global hot key: click new button
		page.div.find('#btn_new').click();
	},
	
	clickSaveButton(page, event) {
		// global hot key: click save button
		page.div.find('#btn_save').click();
	},
	
	clickCloseButton(page, event) {
		// global hot key: click close button
		// note: when changes occur, the button's ID is removed, to prevent accidental data loss
		page.div.find('#btn_close').click();
	},
	
	scrollToPageBox(page, event) {
		// global hot key: scroll to numbered page box
		var nth = parseInt( event.key ) || 10;
		var elem = page.div.find('div.box:visible')[ nth - 1 ];
		if (elem && elem.scrollIntoView) elem.scrollIntoView({ behavior: 'smooth', block: 'start' });
	},
	
	focusSearchField(page, event) {
		// focus primary search field, if one can be found
		page.div.find('.search_box input[type="text"], .box_title_widget input[type="text"]').focus();
	}
	
}); // app
