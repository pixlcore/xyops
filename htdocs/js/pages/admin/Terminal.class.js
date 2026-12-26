// Terminal Page

// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

Page.Terminal = class TermPage extends Page.PageUtils {
	
	onInit() {
		// called once at page load
		var self = this;
		
		app.doUserLogin = function(resp) {
			delete resp.code;
			for (var key in resp) {
				this[key] = resp[key];
			}
			app.setPref('username', resp.username);
		};
		
		app.doUserLogout = function() {
			if (self.term) self.term.write(config.ui.pages.Terminal.access_denied + "\r\n");
		};
		
		app.comm.handleStatusUpdate = function() {};
		app.comm.handleDataUpdate = function() {};
		app.comm.handleSingleDataUpdate = function() {};
		app.comm.handlePageUpdate = function() {};
		app.comm.handleActivity = function() {};
		
		// register an extension for custom socket comm
		// and so we can hook socket login (+reconnect)
		app.extensions.push({
			id: 'int-term',
			obj: {
				handleLogin: function() {
					// user has logged in or reconnected
					if (!self.term) return;
					app.comm.sendCommand('termClientStart', { 
						id: self.termID,  
						server: self.server, 
						opts: {
							cols: self.term.cols,
							rows: self.term.rows
						}
					});
				},
				handleComm: function(socket, data) {
					// received ext message from server
					var func = 'comm_' + data.cmd;
					if (self[func]) self[func](socket, data);
				}
			}
		});
		
		this.div.addClass('fixed_page');
	}
	
	onActivate(args) {
		// page activation
		// title, icon, fields, limits, body
		var self = this;
		if (!this.requireLogin(args)) return true;
		
		$('body').addClass('terminal');
		
		if (!args) args = {};
		this.args = args;
		
		app.setWindowTitle('terminal');
		app.setHeaderTitle('terminal');
		app.showSidebar(false);
		app.setupDragDrop();
		
		this.render();
		
		app.comm.init();
		
		if (!app.getPref('username')) {
			this.term.write( config.ui.pages.Terminal.access_denied + "\r\n" );
		}
		
		return true;
	}
	
	render() {
		// render and init terminal
		var self = this;
		var dark = $('body').hasClass('dark');
		
		this.div.html(`
			<div class="box">
				<div class="box_content">
					<div id="d_term" style="height:calc(100vh - 200px)"></div>
				</div>
			</div>
		`);
		
		var xterm_defaults = config.xterm_defaults || {};
		
		var term = this.term = new Terminal({
			minimumContrastRatio: 4.5,
			scrollOnEraseInDisplay: true,
			lineHeight: 1.2,
			scrollback: 10000,
			cursorStyle: 'block',
			cursorBlink: false,
			
			theme: {
				foreground: app.getCSSVar('--body-text-color'),
				background: app.getCSSVar('--box-background-color'),
				
				// cursor and selection
				cursor: app.getCSSVar('--body-text-color'),
				cursorAccent: dark ? '#181820' : '#FFFFFF',
				selectionBackground: dark ? '#365880' : '#B6D7FF',
				
				// Standard ANSI palette: colors 0 through 7.
				black: dark ? '#30303C' : '#202020',
				red: dark ? '#E06C75' : '#B42318',
				green: dark ? '#98C379' : '#1A7F37',
				yellow: dark ? '#E5C07B' : '#8A6500',
				blue: dark ? '#61AFEF' : '#005CC5',
				magenta: dark ? '#C678DD' : '#8250DF',
				cyan: dark ? '#56B6C2' : '#087C86',
				white: dark ? '#CCCCCC' : '#606060',
				
				// Bright ANSI palette: colors 8 through 15.
				brightBlack: dark ? '#808090' : '#777777',
				brightRed: dark ? '#FF808A' : '#D1242F',
				brightGreen: dark ? '#B3E88D' : '#22863A',
				brightYellow: dark ? '#FFD68A' : '#9A6700',
				brightBlue: dark ? '#80C7FF' : '#0969DA',
				brightMagenta: dark ? '#E0A0F0' : '#A32CC4',
				brightCyan: dark ? '#80D8E0' : '#00818A',
				brightWhite: dark ? '#FFFFFF' : '#333333'
			},
			
			...xterm_defaults
		});
		var fit = this.fit = new FitAddon.FitAddon();
		
		term.loadAddon(fit);
		term.open( document.getElementById('d_term') );
		fit.fit();
		
		term.onResize(function(size) {
			// Called whenever the terminal's columns or rows change.
			// Only send input after the remote terminal has started.
			if (!self.termID) return;
			
			// Forward the input exactly as received.
			app.comm.sendCommand('termClientResize', {
				id: self.termID,
				cols: term.cols,
				rows: term.rows
			});
		});
		
		term.onData(function(data) {
			// Only send input after the remote terminal has started.
			if (!self.termID) return;
			
			// Forward the input exactly as received.
			app.comm.sendCommand('termClientWrite', {
				id: self.termID,
				data: data
			});
		});
		
		term.focus();
	}
	
	comm_termStart(socket, data) {
		// terminal has started, save id
		this.termID = data.id;
		
		// inject user and apply settings
		app.user = data.user;
		app.updateAccessibility();
		
		// Configure Windows compatibility using the remote server's OS version.
		var server = data.server;
		var info = this.serverInfo = server.info;
		
		if (info.platform === 'win32') {
			// Windows releases use major.minor.build, optionally followed by a revision.
			var buildNumber = parseInt((info.release || '').split('.')[2], 10);
			
			if (Number.isFinite(buildNumber) && (buildNumber > 0)) {
				this.term.options.windowsPty = {
					backend: 'conpty',
					buildNumber: buildNumber
				};
			}
		}
		
		// add server to header
		var icon = this.getNiceServerIcon(server);
		var title = data.server.title || app.formatHostname(server.hostname);
		$('div.header > div.header_title').append( `<div class="right mobile_hide"><i class="mdi mdi-${icon}">&nbsp;</i>${title}</div>` );
		
		// ansi utilities
		var ansiColor = function( rgb, text ) {
			return `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m${text}\x1b[0m`;
		};
		var ansiBold = function(text) {
			return `\x1b[1m${text}\x1b[0m`;
		};
		
		// welcome message
		var text = config.ui.pages.Terminal.welcome;
		var os = info.os || { platform: config.ui.labels.unknown, distro: '', release: '' };
		var cpu = info.cpu || { combo: config.ui.labels.unknown, cores: 0 };
		var nice_cpu = cpu.combo + (info.virt?.vendor ? ` / ${info.virt.vendor}` : '');
		var nice_mem = get_text_from_bytes( info.memory?.total || 0 );
		var colors = { blue: [55, 145, 245], green: [40, 167, 69], orange: [253, 126, 20], gray: [138, 147, 155], purple: [140, 60, 220], cyan: [23, 162, 184], teal: [32, 201, 151] };
		var eol = "\r\n";
		
		var welcome = [
			// Blue product title, with a quieter version number.
			ansiColor( colors.blue, ansiBold('🚀  ' + text.title) ) +
				ansiColor( colors.gray, ' v' + app.version ),
			
			// Highlight the server name, with secondary connection details in gray.
			ansiColor( colors.gray, text.server + ' ' ) +
				ansiColor( colors.green, ansiBold(server.title || server.hostname) ) +
				ansiColor( colors.gray, ' (' + (server.title ? `${server.hostname}, ${server.ip}` : server.ip) + ')' ),
			
			// Hardware values use the terminal's normal foreground color.
			ansiColor( colors.gray, text.hardware + ' ' ) +
				ansiColor( colors.purple, ansiBold(nice_cpu) ) +
				ansiColor( colors.gray, ' ' + substitute(text.hardware_details, { cores: cpu.cores, memory: nice_mem }) ),
			
			// OS values also use the normal foreground, with architecture in gray.
			ansiColor( colors.gray, text.os + ' ' ) +
				ansiColor( colors.cyan, ansiBold(os.platform + ' ' + os.distro + ' ' + os.release) ) + 
				ansiColor( colors.gray, ' (' + os.arch + ')' )
		];
		
		if (info.features?.termSend) {
			// Allow the command to move within the translated hint while keeping its ANSI styling.
			var command = ansiColor( colors.teal, ansiBold('xysend FILE') );
			welcome.push( text.file_transfer_hint.split('[command]').map( part => ansiColor(colors.gray, part) ).join(command) );
		}
		
		this.term.write( welcome.join(eol) + eol + eol );
	}
	
	comm_termWrite(socket, data) {
		// terminal has new data for us!
		this.term.write( data.data );
	}
	
	comm_termStats(socket, data) {
		// terminal has new stats for us!
		this.termStats = data.data;
	}
	
	comm_termFile(socket, data) {
		// trigger file download (sent from server)
		this.allowDeactivate = true;
		window.location = data.url;
		
		var file = data.file;
		app.showMessage('info', substitute(config.ui.messages.terminal_file_downloading, {
			filename: encode_entities(file.name),
			size: get_text_from_bytes(file.size)
		}));
		
		setTimeout( () => { delete this.allowDeactivate; }, 1000 );
	}
	
	comm_termClose(socket, data) {
		// terminal has closed remotely
		this.term.write( "\r\n\r\n" + config.ui.pages.Terminal.remote_closed + "\r\n" );
		delete this.termID;
	}
	
	doUploadFiles(prefill) {
		// show dialog to upload files to server
		var self = this;
		var btn = ['file-move', config.ui.buttons.transfer_now];
		var html = '';
		
		app.clearError();
		
		html += `<div class="dialog_intro">${config.ui.intros.upload_terminal_files}</div>`;
		html += '<div class="dialog_box_content scroll maximize">';
		
		// files
		html += this.getFormRow({
			id: 'd_t_files',
			content: this.getDialogFileUploader()
		});
		
		// cwd
		html += this.getFormRow({
			id: 'd_t_cwd',
			content: this.getFormText({
				id: 'fe_t_cwd',
				class: 'monospace',
				spellcheck: 'false',
				value: this.termStats?.cwd || ''
			})
		});
		
		// UID
		html += this.getFormRow({
			id: 'd_t_uid',
			content: this.getFormText({
				id: 'fe_t_uid',
				class: 'monospace',
				spellcheck: 'false',
				value: this.termStats?.uid ?? ''
			})
		});
		
		// GID
		html += this.getFormRow({
			id: 'd_t_gid',
			content: this.getFormText({
				id: 'fe_t_gid',
				class: 'monospace',
				spellcheck: 'false',
				value: this.termStats?.gid ?? ''
			})
		});
		
		html += '</div>';
		
		Dialog.confirm( 'upload_terminal_files', html, btn, function(result) {
			if (!result) return;
			app.clearError();
			
			var cwd = $('#fe_t_cwd').val();
			var uid = $('#fe_t_uid').val();
			var gid = $('#fe_t_gid').val();
			
			if (!self.dialogFiles || !self.dialogFiles.length) {
				return app.doError('terminal_upload_no_files');
			}
			
			app.comm.sendCommand('termClientFiles', {
				id: self.termID,
				files: self.dialogFiles,
				cwd: cwd,
				uid: uid,
				gid: gid
			});
			
			Dialog.hide();
			delete self.dialogFiles; // destructive
			app.showMessage('info', 'terminal_files_transferring');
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
		
		if (prefill) Dialog.onDragDrop(prefill);
		
		Dialog.autoResize();
	}
	
	onDragDrop(files) {
		if (!this.termID) return;
		if (!this.serverInfo?.features?.termFiles) return app.doError('terminal_upload_unsupported');
		this.doUploadFiles(files);
	}
	
	onResize() {
		// called when browser window resizes
		if (this.fit) this.fit.fit();
	}
	
	onBeforeUnload() {
		// Request confirmation while a terminal session is active.
		if (this.allowDeactivate) return false;
		if (this.termID) return config.ui.pages.Terminal.close_confirmation;
	}
	
	onDeactivate() {
		// Allow the login workflow to refresh or redirect before rendering.
		if (!this.term) return true;
		
		// do not allow page to deactivate (standalone)
		if (this.allowDeactivate) return true;
		return false;
	}
	
};
