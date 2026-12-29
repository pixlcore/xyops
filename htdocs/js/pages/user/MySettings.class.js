// User Page -- My Settings

// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

Page.MySettings = class MySettings extends Page.Base {
	
	onInit() {
		// called once at page load
	}
	
	onActivate(args) {
		// page activation
		if (!this.requireLogin(args)) return true;
		
		if (!args) args = {};
		this.args = args;
		
		app.setWindowTitle( config.ui.titles.preferences );
		app.setHeaderTitle('user_settings');
		app.showSidebar(true);
		
		this.receiveUser({ user: app.user });
		return true;
	}
	
	receiveUser(resp) {
		var self = this;
		var html = '';
		var user = resp.user;
		
		var ropts = Intl.DateTimeFormat().resolvedOptions();
		
		// Show the detected language and region without mistaking scripts or extensions for regions.
		var locale = new Intl.Locale(ropts.locale);
		var lang = locale.language;
		var reg = locale.region || locale.maximize().region;
		var auto_detect = config.ui.menu_bits.auto_detect_value;
		
		html += '<div class="box">';
		html += '<div class="box_title">';
			html += config.ui.titles.localization_settings;
			html += `<div class="button right phone_collapse" onClick="$P().reset_loc()"><i class="mdi mdi-undo-variant">&nbsp;</i><span>${config.ui.buttons.reset_to_defaults}</span></div>`;
		html += '</div>';
		html += '<div class="box_content" style="margin-bottom:30px">';
		
		// Language
		var langs = [
			{ id: '', title: substitute(auto_detect, { value: this.getNiceLanguage(lang) }) }
		].concat(app.config.intl.languages);
		
		html += this.getFormRow({
			id: 'd_ms_language',
			content: this.getFormMenuSingle({
				id: 'fe_ms_language',
				options: langs,
				value: user.language || '',
				onChange: '$P().update_date_time_preview(true)'
			})
		});
		
		// Region
		var regs = [
			{ id: '', title: substitute(auto_detect, { value: this.getNiceRegion(reg) }) }
		].concat(app.config.intl.regions);
		
		html += this.getFormRow({
			id: 'd_ms_region',
			content: this.getFormMenuSingle({
				id: 'fe_ms_region',
				options: regs,
				value: user.region || '',
				onChange: '$P().update_date_time_preview(true)'
			})
		});
		
		// Timezone
		var zones = [
			{ id: '', title: substitute(auto_detect, { value: ropts.timeZone }) }
		].concat(app.config.intl.timezones);
		
		html += this.getFormRow({
			id: 'd_ms_tz',
			content: this.getFormMenuSingle({
				id: 'fe_ms_tz',
				options: zones,
				value: user.timezone || '',
				onChange: '$P().update_date_time_preview(true)'
			})
		});
		
		// Number Format
		var nums = [
			{ id: '', title: substitute(auto_detect, { value: this.getNiceNumberingSystem(ropts.numberingSystem) }) }
		].concat(app.config.intl.numberingSystems);
		
		html += this.getFormRow({
			id: 'd_ms_numformat',
			content: this.getFormMenuSingle({
				id: 'fe_ms_numformat',
				options: nums,
				value: user.num_format || '',
				onChange: '$P().update_date_time_preview(true)'
			})
		});
		
		// 12 hour 24 hour?
		html += this.getFormRow({
			id: 'd_ms_hrcycle',
			content: this.getFormMenuSingle({
				id: 'fe_ms_hrcycle',
				options: app.config.intl.hourCycles,
				value: user.hour_cycle || '',
				onChange: '$P().update_date_time_preview(true)'
			})
		});
		
		// milliseconds
		html += this.getFormRow({
			id: 'd_ms_milliseconds',
			content: this.getFormCheckbox({
				id: 'fe_ms_milliseconds',
				checked: !!user.milliseconds,
				onChange: '$P().update_date_time_preview(true)'
			})
		});
		
		// preview
		html += this.getFormRow({
			id: 'd_ms_preview',
			content: '<div id="d_ms_dt_preview" style="font-weight:bold"></div>'
		});
		
		html += '</div>'; // box_content
		
		// buttons at bottom
		// html += '<div class="box_buttons">';
		// 	html += '<div class="button primary" onClick="$P().saveChanges()"><i class="mdi mdi-floppy">&nbsp;</i>Save Changes</div>';
		// html += '</div>'; // box_buttons
		
		html += '</div>'; // box
		
		html += '<div class="box">';
		html += '<div class="box_title">';
			html += config.ui.titles.user_interface_settings;
			html += `<div class="button right phone_collapse" onClick="$P().reset_ui()"><i class="mdi mdi-undo-variant">&nbsp;</i><span>${config.ui.buttons.reset_to_defaults}</span></div>`;
		html += '</div>';
		html += '<div class="box_content" style="margin-bottom:30px">';
		
		// sidebar sections
		var sidebar_sections = config.ui.sidebar_sections.filter( function(section) {
			if (!config.hide_sidebar_sections) return true;
			return !config.hide_sidebar_sections.includes(section.id);
		} );
		html += this.getFormRow({
			id: 'd_ms_sidebar',
			content: this.getFormMenuMulti({
				id: 'fe_ms_sidebar',
				options: sidebar_sections,
				values: user.sidebar || sidebar_sections.map( section => section.id ),
				onChange: '$P().saveChanges()',
				'data-hold': 1,
				'data-select-all': 1
			})
		});
		
		// motion preference
		html += this.getFormRow({
			id: 'd_ms_motionacc',
			content: this.getFormMenuSingle({
				id: 'fe_ms_motionacc',
				value: user.motion || 'auto',
				onChange: '$P().saveChanges()'
			})
		});
		
		// contrast preference
		html += this.getFormRow({
			id: 'd_ms_contrastacc',
			content: this.getFormMenuSingle({
				id: 'fe_ms_contrastacc',
				value: user.contrast || 'auto',
				onChange: '$P().previewContrastMode(this)'
			})
		});
		
		// color acc mode
		html += this.getFormRow({
			id: 'd_ms_coloracc',
			content: this.getFormCheckbox({
				id: 'fe_ms_coloracc',
				checked: !!user.color_acc,
				onChange: '$P().previewColorMode(this)'
			})
		});
		
		// flat appearance preference
		html += this.getFormRow({
			id: 'd_ms_flatacc',
			content: this.getFormCheckbox({
				id: 'fe_ms_flatacc',
				checked: !!user.flat_acc,
				onChange: '$P().previewFlatMode(this)'
			})
		});
		
		// wide tables
		html += this.getFormRow({
			id: 'd_ms_widetables',
			content: this.getFormCheckbox({
				id: 'fe_ms_widetables',
				checked: !!user.wide_tables,
				onChange: '$P().saveChanges()'
			})
		});
		
		// show page descriptions
		html += this.getFormRow({
			id: 'd_ms_pageinfo',
			content: this.getFormCheckbox({
				id: 'fe_ms_pageinfo',
				checked: !!user.page_info,
				onChange: '$P().saveChanges()'
			})
		});
		
		// whimsy (effects)
		html += this.getFormRow({
			id: 'd_ms_effects',
			content: this.getFormCheckbox({
				id: 'fe_ms_effects',
				checked: !!user.effects,
				onChange: '$P().previewVisualEffects(this)'
			})
		});
		
		// privacy mode
		html += this.getFormRow({
			id: 'd_ms_privacy',
			content: this.getFormCheckbox({
				id: 'fe_ms_privacy',
				checked: !!user.privacy_mode,
				onChange: '$P().previewPrivacyMode(this)'
			}),
			'data-private': ''
		});
		
		html += '</div>'; // box_content
		
		// buttons at bottom
		// html += '<div class="box_buttons">';
		// 	html += '<div class="button primary" onClick="$P().saveChanges()"><i class="mdi mdi-floppy">&nbsp;</i>Save Changes</div>';
		// html += '</div>'; // box_buttons
		
		html += '</div>'; // box
		
		// notification settings
		html += '<div class="box">';
		html += '<div class="box_title">';
			html += config.ui.titles.notification_settings;
			html += `<div class="button right phone_collapse" onClick="$P().reset_notify()"><i class="mdi mdi-undo-variant">&nbsp;</i><span>${config.ui.buttons.reset_to_defaults}</span></div>`;
		html += '</div>';
		html += '<div class="box_content" style="margin-bottom:30px">';
		
		// toast corner
		html += this.getFormRow({
			id: 'd_ms_toast_loc',
			content: this.getFormMenuSingle({
				id: 'fe_ms_toast_loc',
				value: user.toast_loc || 'bottom_left',
				onChange: '$P().previewToast()',
			}),
			suffix: `<div class="form_suffix_icon mdi mdi-play-circle-outline" title="${encode_attrib_entities(config.ui.tooltips.test_notification)}" onClick="$P().testToast(event)" onMouseDown="event.preventDefault();"></div>`
		});
		
		// toast_max_unstacked
		html += this.getFormRow({
			id: 'd_ms_toast_max_unstacked',
			content: this.getFormRange({
				id: 'fe_ms_toast_max_unstacked',
				min: 1,
				max: 50,
				step: 1,
				value: user.toast_max_unstacked || 2,
				onChange: '$P().previewToast()'
			})
		});
		
		// toast_max_stacked
		html += this.getFormRow({
			id: 'd_ms_toast_max_stacked',
			content: this.getFormRange({
				id: 'fe_ms_toast_max_stacked',
				min: 1,
				max: 50,
				step: 1,
				value: user.toast_max_stacked || 8,
				onChange: '$P().previewToast()'
			})
		});
		
		// os notifications
		html += this.getFormRow({
			id: 'd_ms_notify',
			content: this.getFormCheckbox({
				id: 'fe_ms_notify',
				checked: user.notifications,
				disabled: !app.secure,
				onChange: '$P().saveChanges()'
			}),
			caption: config.ui.pages.MySettings.notify_requires_tls
		});
		
		html += '</div>'; // box_content
		html += '</div>'; // box
		
		// a/v settings
		html += '<div class="box">';
		html += '<div class="box_title">';
			html += config.ui.titles.audio_visual_adjustments;
			html += `<div class="button right phone_collapse" onClick="$P().reset_av()"><i class="mdi mdi-undo-variant">&nbsp;</i><span>${config.ui.buttons.reset_to_defaults}</span></div>`;
			html += `<div class="box_subtitle" style="font-style:italic; color:var(--label-color)">${config.ui.labels.reset_av_shortcut}</div>`;
		html += '</div>';
		html += '<div class="box_content" style="margin-bottom:30px">';
		
		// sound volume
		html += this.getFormRow({
			id: 'd_ms_volume',
			content: this.getFormRange({
				id: 'fe_ms_volume',
				min: 0,
				max: 10,
				step: 1,
				value: user.volume || 0,
				onChange: '$P().saveChanges()'
			}),
			suffix: `<div class="form_suffix_icon mdi mdi-play-circle-outline" title="${encode_attrib_entities(config.ui.tooltips.preview_volume)}" onClick="$P().playPreviewSound()" onMouseDown="event.preventDefault();"></div>`,
			// caption: 'Select your desired audio volume level for app notifications.'
		});
		
		// brightness
		html += this.getFormRow({
			id: 'd_ms_brightness',
			content: this.getFormRange({
				id: 'fe_ms_brightness',
				min: 0,
				max: 200,
				step: 1,
				value: user.filters.brightness || 0,
				onInput: '$P().previewFilters()',
				onChange: '$P().saveChanges()'
			}),
			suffix: '<div class="form_suffix_symbol">%</div>'
		});
		
		// contrast
		html += this.getFormRow({
			id: 'd_ms_contrast',
			content: this.getFormRange({
				id: 'fe_ms_contrast',
				min: 0,
				max: 200,
				step: 1,
				value: user.filters.contrast || 0,
				onInput: '$P().previewFilters()',
				onChange: '$P().saveChanges()'
			}),
			suffix: '<div class="form_suffix_symbol">%</div>'
		});
		
		// hue
		html += this.getFormRow({
			id: 'd_ms_hue',
			content: this.getFormRange({
				id: 'fe_ms_hue',
				min: -180,
				max: 180,
				step: 1,
				value: user.filters.hue || 0,
				onInput: '$P().previewFilters()',
				onChange: '$P().saveChanges()'
			}),
			suffix: '<div class="form_suffix_symbol"><i class="mdi mdi-triangle-outline"></i></div>'
		});
		
		// saturation
		html += this.getFormRow({
			id: 'd_ms_saturation',
			content: this.getFormRange({
				id: 'fe_ms_saturation',
				min: 0,
				max: 200,
				step: 1,
				value: user.filters.saturation || 0,
				onInput: '$P().previewFilters()',
				onChange: '$P().saveChanges()'
			}),
			suffix: '<div class="form_suffix_symbol">%</div>'
		});
		
		// sepia
		html += this.getFormRow({
			id: 'd_ms_sepia',
			content: this.getFormRange({
				id: 'fe_ms_sepia',
				min: 0,
				max: 100,
				step: 1,
				value: user.filters.sepia || 0,
				onInput: '$P().previewFilters()',
				onChange: '$P().saveChanges()'
			}),
			suffix: '<div class="form_suffix_symbol">%</div>'
		});
		
		// grayscale
		html += this.getFormRow({
			id: 'd_ms_grayscale',
			content: this.getFormRange({
				id: 'fe_ms_grayscale',
				min: 0,
				max: 100,
				step: 1,
				value: user.filters.grayscale || 0,
				onInput: '$P().previewFilters()',
				onChange: '$P().saveChanges()'
			}),
			suffix: '<div class="form_suffix_symbol">%</div>'
		});
		
		html += '</div>'; // box_content
		html += '</div>'; // box
		
		// hot keys
		html += '<div class="box" id="d_hot_keys">';
			html += '<div class="box_title">';
				html += `<span>${config.ui.titles.keyboard_shortcuts}</span>`;
				html += `<div class="button right phone_collapse" onClick="$P().reset_keys()"><i class="mdi mdi-undo-variant">&nbsp;</i><span>${config.ui.buttons.reset_to_defaults}</span></div>`;
			html += '</div>';
			html += '<div class="box_content table">';
				html += this.getHotKeyTable();
			html += '</div>'; // box_content
		html += '</div>'; // box
		
		// admin section
		if (app.isAdmin()) {
			html += '<div class="box">';
			html += '<div class="box_title">';
				html += config.ui.titles.administrator_settings;
				html += `<div class="button right phone_collapse" onClick="$P().reset_admin()"><i class="mdi mdi-undo-variant">&nbsp;</i><span>${config.ui.buttons.reset_to_defaults}</span></div>`;
			html += '</div>';
			html += '<div class="box_content" style="margin-bottom:30px">';
			
			html += this.getFormRow({
				id: 'd_ms_admin_notify_sys',
				content: this.getFormCheckbox({
					id: 'fe_ms_admin_notify_sys',
					checked: !user.admin_hide_notify_sys,
					onChange: '$P().saveChanges()'
				})
			});
			
			html += this.getFormRow({
				id: 'd_ms_admin_notify_user',
				content: this.getFormCheckbox({
					id: 'fe_ms_admin_notify_user',
					checked: !user.admin_hide_notify_user,
					onChange: '$P().saveChanges()'
				})
			});
			
			html += this.getFormRow({
				id: 'd_ms_admin_show_invisibles',
				content: this.getFormCheckbox({
					id: 'fe_ms_admin_show_invisibles',
					checked: !!user.admin_show_invisibles,
					onChange: '$P().saveChanges()'
				})
			});
			
			html += '</div>'; // box_content
			html += '</div>'; // box
		} // admin
		
		this.div.html( html ).buttonize();
		SingleSelect.init( this.div.find('#fe_ms_language, #fe_ms_region, #fe_ms_tz, #fe_ms_numformat, #fe_ms_hrcycle, #fe_ms_motionacc, #fe_ms_contrastacc, #fe_ms_toast_loc') );
		MultiSelect.init( this.div.find('#fe_ms_sidebar') );
		this.update_date_time_preview();
	}
	
	testToast(event) {
		// send a randomly generated test notification
		var type = rand_array([ 'info', 'success', 'warning', 'error', 'critical', 'suspended', 'channel' ]);
		var messages = config.ui.pages.MySettings.test_notifications;
		var lifetime = event.altKey ? 600 : 10;
		
		if (type == 'channel') {
			var channel = rand_array( app.channels || [] ) || { id: 'unknown' };
			app.showChannelMessage({ channel: channel.id, message: messages.channel, lifetime: lifetime });
			return;
		}
		
		var thing = config.ui.data_types[ rand_array( Object.keys(config.ui.data_types) ) ].name;
		var template = messages[type];
		if (Array.isArray(template)) template = rand_array(template);
		app.showMessage(type, substitute(template, { thing }), lifetime);
	}
	
	previewToast() {
		// set toast option and refresh toasts
		app.user.toast_loc = $('#fe_ms_toast_loc').val();
		app.user.toast_max_stacked = parseInt( $('#fe_ms_toast_max_stacked').val() );
		app.user.toast_max_unstacked = parseInt( $('#fe_ms_toast_max_unstacked').val() );
		app.updateAccessibility();
		this.saveChanges();
	}
	
	previewContrastMode(elem) {
		// set local mode on change
		app.user.contrast = $(elem).val();
		app.updateAccessibility();
		this.saveChanges();
	}
	
	previewColorMode(elem) {
		// set local mode on change
		app.user.color_acc = $(elem).is(':checked');
		app.updateAccessibility();
		this.saveChanges();
	}
	
	previewFlatMode(elem) {
		// preview the appearance immediately, then persist the preference
		app.user.flat_acc = $(elem).is(':checked');
		app.updateAccessibility();
		this.saveChanges();
	}
	
	previewPrivacyMode(elem) {
		// set local mode on change
		app.user.privacy_mode = $(elem).is(':checked');
		app.updateAccessibility();
		this.saveChanges();
	}
	
	previewVisualEffects(elem) {
		// preview fireworks if checkbox is checked
		app.user.effects = $(elem).is(':checked');
		app.confetti({
			particleCount: 150,
			origin: elem
		});
		this.saveChanges();
	}
	
	playPreviewSound() {
		// play preview sound at new volume level (unless zero)
		var volume = parseInt( this.div.find('#fe_ms_volume').val() );
		if (volume > 0) app.playSound( rand_array(app.sounds), volume);
	}
	
	previewFilters() {
		// preview page backdrop filters
		var filters = app.user.filters;
		filters.brightness = parseInt( this.div.find('#fe_ms_brightness').val() );
		filters.contrast = parseInt( this.div.find('#fe_ms_contrast').val() );
		filters.hue = parseInt( this.div.find('#fe_ms_hue').val() );
		filters.saturation = parseInt( this.div.find('#fe_ms_saturation').val() );
		filters.sepia = parseInt( this.div.find('#fe_ms_sepia').val() );
		filters.grayscale = parseInt( this.div.find('#fe_ms_grayscale').val() );
		app.updateAccessibility();
	}
	
	update_date_time_preview(do_save) {
		// update date/time preview
		var json = this.get_settings_form_json();
		var ropts = Intl.DateTimeFormat().resolvedOptions();
		
		// Match the app's locale handling while previewing the current form preferences.
		var locale = new Intl.Locale(ropts.locale);
		var reg = json.region || locale.region || locale.maximize().region;
		locale = new Intl.Locale(json.language || locale.toString(), { region: reg });
		
		var opts = {
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			weekday: 'long',
			hour: 'numeric',
			minute: '2-digit',
			second: '2-digit',
			fractionalSecondDigits: json.milliseconds ? 3 : undefined,
			locale: locale.toString(),
			timeZone: json.timezone || ropts.timeZone,
			numberingSystem: json.num_format || ropts.numberingSystem,
			hourCycle: json.hour_cycle
		};
		
		this.div.find('#d_ms_dt_preview').html( (new Date()).toLocaleString( opts.locale, opts ) );
		if (do_save) this.saveChanges();
	}
	
	/* "global": {
		"clickSearchNavPrev": { "keys": ["ArrowLeft"], "title": "Previous Search Page" },
		"clickSearchNavNext": { "keys": ["ArrowRight"], "title": "Next Search Page" },
		"clickNewButton": { "keys": ["KeyN"], "title": "Create New" },
		"clickSaveButton": { "keys": ["Meta+KeyS", "Control+KeyS"], "title": "Save Changes" },
		"clickCloseButton": { "keys": ["Escape"], "title": "Close Editor" },
		"scrollToPageBox": { "keys": ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0"], "title": "Scroll to Section" }
	},
	"Groups": {
		"goEditGroup": { "sub": "view", "keys": ["KeyE"], "title": "Edit Group" },
		"chooseHistoricalView": { "sub": "view", "keys": ["KeyH"], "title": "Historical View" },
		"createSnapshot": { "sub": "view", "keys": ["Meta+KeyS", "Control+KeyS"], "title": "Take Snapshot" },
		"openWatchDialog": { "sub": "view", "keys": ["KeyW"], "title": "Add Group Watch" },
		"addServerToGroup": { "sub": "view", "keys": ["KeyA"], "title": "Add Server to Group" }
	}, */
	
	renderHotKeys() {
		// refresh hot key table
		this.div.find('#d_hot_keys > div.box_content').html( this.getHotKeyTable() );
	}
	
	getHotKeyTable() {
		// get HTML for hot key table
		var self = this;
		var groups = config.ui.pages.MySettings.hot_key_groups;
		var html = '';
		var rows = [];
		var user_keys = app.user.hot_keys || {};
		
		for (var page_id in config.ui.hot_keys) {
			var page_keys = config.ui.hot_keys[page_id];
			
			for (var key_id in page_keys) {
				var key_def = page_keys[key_id];
				var full_key_id = page_id + '-' + key_id;
				
				var row = {
					id: full_key_id,
					page_id: page_id,
					title: key_def.title,
					keys: key_def.keys
				};
				if (user_keys[full_key_id]) {
					row.keys = user_keys[full_key_id];
					row.edited = true;
				}
				
				rows.push(row);
			} // foreach key
		} // foreach page
		
		var grid_args = {
			id: 't_ms_hot_keys',
			rows: rows,
			class: 'data_grid hot_key_grid',
		};
		
		html += this.getBasicGrid( grid_args, function(item, idx) {
			var group = groups[item.page_id] || item.page_id;
			var tds = [
				'<span><i class="mdi mdi-' + ((item.page_id == 'Global') ? 'earth' : 'folder-open-outline') + '">&nbsp;</i>' + group + '</span>',
				`<a class="link icon_pad" onClick="$P().doEditHotKey(this)" data-keyid="${item.id}"><i class="mdi mdi-keyboard-outline"></i><b>${item.title}</b></a>`,
				self.getNiceHotKeyList(item.keys, ' , ') || '&nbsp;',
				item.edited ? '<i class="mdi mdi-checkbox-marked-outline"></i>' : '-',
				`<button class="link" onClick="$P().doEditHotKey(this)" data-keyid="${item.id}"><b>${config.ui.links.edit_keys}</b></button>`
			];
			return tds;
		}); // grid
		
		return html;
	}
	
	doEditHotKey(elem) {
		// pop dialog to edit keybind
		var self = this;
		var full_key_id = $(elem).data('keyid');
		var [ page_id, key_id ] = full_key_id.split(/\-/);
		var page_keys = config.ui.hot_keys[page_id];
		var key_def = page_keys[key_id];
		var user_keys = app.user.hot_keys || {};
		var values = user_keys[full_key_id] || key_def.keys;
		var group = config.ui.pages.MySettings.hot_key_groups[page_id] || page_id;
		var title = substitute(config.ui.titles.edit_hot_key, { group, action: key_def.title });
		var html = '<div class="dialog_box_content maximize">';
		
		// hot key
		html += this.getFormRow({
			id: 'd_ms_bound_keys',
			content: this.getFormMenuMulti({
				id: 'fe_hot_keys',
				options: values.map( function(key) { return { id: key, title: KeySelect.getKeyLabel(key) }; } ),
				values: values,
				icon: 'keyboard-outline',
				default_icon: 'keyboard-outline',
				// 'data-shrinkwrap': 1
			})
		});
		
		html += '</div>';
		
		var buttons_html = "";
		buttons_html += `<div class="button mobile_collapse" onClick="Dialog.hide()"><i class="mdi mdi-close-circle-outline">&nbsp;</i><span>${config.ui.buttons.cancel}</span></div>`;
		buttons_html += `<div class="button danger mobile_collapse" id="btn_hotkey_reset"><i class="mdi mdi-undo-variant">&nbsp;</i><span>${config.ui.buttons.reset_to_defaults}</span></div>`;
		buttons_html += `<div class="button primary" id="btn_hotkey_save"><i class="mdi mdi-floppy">&nbsp;</i><span>${config.ui.buttons.save_changes}</span></div>`;
		
		Dialog.showSimpleDialog(title, html, buttons_html);
		
		// special mode for key capture
		Dialog.active = 'confirmation';
		Dialog.confirm_callback = function(result) { 
			if (result) Dialog.hide(); 
		};
		
		$('#btn_hotkey_reset').on('click', function() {
			// $('#fe_hot_keys').val( key_def.keys ).trigger('change');
			if (!app.user.hot_keys) app.user.hot_keys = {};
			delete app.user.hot_keys[full_key_id];
			Dialog.hide();
			self.receiveUser({ user: app.user });
			self.saveHotKeyChanges();
		});
		
		$('#btn_hotkey_save').on('click', function() {
			if (!app.user.hot_keys) app.user.hot_keys = {};
			app.user.hot_keys[full_key_id] = $('#fe_hot_keys').val();
			Dialog.hide();
			self.receiveUser({ user: app.user });
			self.saveHotKeyChanges();
		});
		
		KeySelect.init( '#fe_hot_keys' );
		Dialog.autoResize();
	}
	
	saveHotKeyChanges() {
		// persist hot keys back to user storage
		app.api.post( 'app/user_settings', { hot_keys: app.user.hot_keys }, function(resp) {
			app.user = resp.user;
			app.applyUserRoles();
		});
	}
	
	get_default_user_prefs() {
		// merge stock user prefs and custom user prefs
		return merge_objects( config.ui.default_user_prefs, config.default_user_prefs );
	}
	
	reset_keys() {
		// reset hot keys to defaults
		var user = app.user;
		
		user.hot_keys = {};
		
		this.receiveUser({ user: app.user });
		this.saveHotKeyChanges();
	}
	
	reset_loc() {
		// reset localization settings
		var user = app.user;
		var defaults = this.get_default_user_prefs();
		
		user.language = defaults.language;
		user.region = defaults.region;
		user.timezone = defaults.timezone;
		user.num_format = defaults.num_format;
		user.hour_cycle = defaults.hour_cycle;
		
		this.receiveUser({ user: app.user });
		this.saveChanges();
	}
	
	reset_ui() {
		// reset ui settings
		var user = app.user;
		var defaults = this.get_default_user_prefs();
		
		user.motion = defaults.motion;
		user.contrast = defaults.contrast;
		user.color_acc = defaults.color_acc;
		user.flat_acc = !!defaults.flat_acc;
		user.privacy_mode = defaults.privacy_mode;
		user.page_info = defaults.page_info;
		user.effects = defaults.effects;
		
		this.receiveUser({ user: app.user });
		app.updateAccessibility();
		this.saveChanges();
	}
	
	reset_notify() {
		// reset notification settings
		var user = app.user;
		var defaults = this.get_default_user_prefs();
		
		user.toast_loc = defaults.toast_loc;
		user.toast_max_stacked = defaults.toast_max_stacked || 8;
		user.toast_max_unstacked = defaults.toast_max_unstacked || 2;
		user.notifications = defaults.notifications;
		
		this.receiveUser({ user: app.user });
		app.updateAccessibility();
		this.saveChanges();
	}
	
	reset_av() {
		// reset av settings
		var user = app.user;
		var defaults = this.get_default_user_prefs();
		
		user.filters = deep_copy_object(defaults.filters);
		
		this.receiveUser({ user: app.user });
		app.updateAccessibility();
		this.saveChanges();
	}
	
	reset_admin() {
		// reset admin settings
		var user = app.user;
		var defaults = this.get_default_user_prefs();
		
		user.admin_hide_notify_sys = false;
		user.admin_hide_notify_user = false;
		
		this.receiveUser({ user: app.user });
		this.saveChanges();
	}
	
	get_settings_form_json() {
		// get all form settings into object for saving
		var settings = {
			language: this.div.find('#fe_ms_language').val(),
			region: this.div.find('#fe_ms_region').val(),
			timezone: this.div.find('#fe_ms_tz').val(),
			num_format: this.div.find('#fe_ms_numformat').val(),
			hour_cycle: this.div.find('#fe_ms_hrcycle').val(),
			milliseconds: this.div.find('#fe_ms_milliseconds').is(':checked'),
			volume: parseInt( this.div.find('#fe_ms_volume').val() ),
			motion: this.div.find('#fe_ms_motionacc').val(),
			contrast: this.div.find('#fe_ms_contrastacc').val(),
			color_acc: this.div.find('#fe_ms_coloracc').is(':checked'),
			flat_acc: this.div.find('#fe_ms_flatacc').is(':checked'),
			wide_tables: this.div.find('#fe_ms_widetables').is(':checked'),
			privacy_mode: this.div.find('#fe_ms_privacy').is(':checked'),
			page_info: this.div.find('#fe_ms_pageinfo').is(':checked'),
			notifications: this.div.find('#fe_ms_notify').is(':checked'),
			effects: this.div.find('#fe_ms_effects').is(':checked'),
			sidebar: this.div.find('#fe_ms_sidebar').val(),
			filters: {}
		};
		
		settings.toast_loc = $('#fe_ms_toast_loc').val();
		settings.toast_max_stacked = parseInt( $('#fe_ms_toast_max_stacked').val() );
		settings.toast_max_unstacked = parseInt( $('#fe_ms_toast_max_unstacked').val() );
		
		var filters = settings.filters;
		filters.brightness = parseInt( this.div.find('#fe_ms_brightness').val() );
		filters.contrast = parseInt( this.div.find('#fe_ms_contrast').val() );
		filters.hue = parseInt( this.div.find('#fe_ms_hue').val() );
		filters.saturation = parseInt( this.div.find('#fe_ms_saturation').val() );
		filters.sepia = parseInt( this.div.find('#fe_ms_sepia').val() );
		filters.grayscale = parseInt( this.div.find('#fe_ms_grayscale').val() );
		
		if (app.isAdmin()) {
			settings.admin_hide_notify_sys = !this.div.find('#fe_ms_admin_notify_sys').is(':checked');
			settings.admin_hide_notify_user = !this.div.find('#fe_ms_admin_notify_user').is(':checked');
			settings.admin_show_invisibles = this.div.find('#fe_ms_admin_show_invisibles').is(':checked');
		}
		
		return settings;
	}
	
	onKeyDown(event) {
		// esc key needs to reset av settings
		if (event.keyCode == 27) this.reset_av();
	}
	
	saveChanges() {
		// save changes to user info
		var self = this;
		app.clearError();
		// Dialog.showProgress( 1.0, "Saving preferences..." );
		
		var json = this.get_settings_form_json();
		
		app.api.post( 'app/user_settings', json, function(resp) {
			// save complete
			// Dialog.hideProgress();
			// app.showMessage('success', "Your settings were saved successfully.");
			
			app.user = resp.user;
			
			// app.prepUser();
			app.applyUserRoles();
			app.initSidebarTabs();
			app.updateHeaderInfo();
			app.updateAccessibility();
			app.setupNotifications();
		} );
	}
	
	onDeactivate() {
		// called when page is deactivated
		this.div.html( '' );
		return true;
	}
	
};
