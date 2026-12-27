// Send pretty HTML formatted emails on xyOps stationary, 
// using markdown source with {{mustache}} macros.
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const Path = require('path');
const marked = require('marked');
const Tools = require('pixl-tools');
const PixlMail = require('pixl-mail');

// Shared email styles.  Markdown receives these as it is rendered, so email
// clients do not need to preserve a stylesheet or support CSS selectors.
const emailStyles = {
	block: 'margin-top: 0; margin-bottom: 16px; line-height: 1.5;',
	heading: 'margin-top: 0; margin-bottom: 16px; font-weight: 600; line-height: 1.25; color: rgb(60, 70, 85);',
	mono: "font-family: SFMono-Regular,Menlo,Monaco,Consolas,'Liberation Mono','Courier New',monospace;",
	blockquote: 'border-left: 2px solid rgb(185, 190, 200); margin-left: 0; padding-left: 30px; font-style: italic; color: rgb(115, 115, 130);',
	table: 'border: 1px solid rgb(227, 229, 233); border-collapse: collapse; border-spacing: 0; font-size: 15px;',
	th: 'padding: 3px 20px 3px 3px; border-bottom: 1px solid rgb(227, 229, 233); background-color: rgb(248, 250, 252); color: rgb(115, 115, 130); white-space: nowrap; font-size: 15px;',
	td: 'padding: 2px 15px 2px 3px; border-bottom: 1px solid rgb(227, 229, 233); font-size: 15px;',
	code: 'background-color: rgb(248, 250, 252); border: 1px solid rgb(227, 229, 233); border-radius: 4px; padding: 2px 4px; margin-left: 3px; margin-right: 3px; font-size: 0.85em;',
	pre: 'white-space: pre-wrap; overflow-wrap: break-word; word-wrap: break-word; border-radius: 2px; padding: 2px 4px 4px; font-size: 13px; margin-left: 10px;',
	button: 'position: relative; display: inline-block; height: 30px; line-height: 28px; padding: 0px 10px; background: rgb(255, 255, 255); color: rgb(115, 115, 130); border: 1px solid rgb(227, 229, 233); border-radius: 5px; cursor: pointer; text-decoration: none; font-size: 13px; font-weight: bold; text-align: center; user-select: none; -moz-user-select: none; -webkit-user-select: none;'
};

class EmailRenderer extends marked.Renderer {
	
	style(html, css) {
		// Only decorate the opening tag emitted by Marked itself.  Raw HTML uses
		// the inherited html() method and keeps responsibility for its own styles.
		return html.replace(/^<\w+/, tag => tag + ' style="box-sizing: border-box; ' + css + '"');
	}
	
	heading(text, level, raw, slugger) {
		// Preserve Marked's heading IDs and options while adding email styling.
		var css = emailStyles.heading + ((level >= 5) ? ' font-size: 13px;' : '');
		return this.style(super.heading(text, level, raw, slugger), css);
	}
	
	paragraph(text) {
		return this.style(super.paragraph(text), emailStyles.block);
	}
	
	blockquote(quote) {
		return this.style(super.blockquote(quote), emailStyles.block + ' ' + emailStyles.blockquote);
	}
	
	list(body, ordered, start) {
		// Let Marked retain ordered-list starting numbers and nested markup.
		return this.style(super.list(body, ordered, start), emailStyles.block);
	}
	
	listitem(text, task, checked) {
		var css = 'line-height: 1.5;' + (task ? ' list-style-type: none;' : '');
		return this.style(super.listitem(text, task, checked), css);
	}
	
	checkbox(checked) {
		// Keep the disabled/checked attributes supplied by Marked for task lists.
		return this.style(super.checkbox(checked), 'font: inherit; margin: 0; overflow: visible; padding: 0;');
	}
	
	table(header, body) {
		return this.style(super.table(header, body), emailStyles.block + ' ' + emailStyles.table);
	}
	
	tablecell(content, flags) {
		// Inline alignment as well as the legacy align attribute, so Markdown's
		// left/center/right column alignment survives in different email clients.
		var css = (flags.header ? emailStyles.th : emailStyles.td);
		css += ' text-align: ' + (flags.align || 'left') + ';';
		return this.style(super.tablecell(content, flags), css);
	}
	
	code(code, infostring, escaped) {
		// Use Marked's escaping, language classes and optional highlighting.
		// The inner code tag inherits the PRE's size and wrapping, without the
		// borders or relative font size used by inline code spans.
		var html = super.code(code, infostring, escaped);
		html = html.replace('<code', '<code style="' + emailStyles.mono + ' font-size: inherit; white-space: inherit;"');
		return this.style(html, emailStyles.block + ' ' + emailStyles.mono + ' ' + emailStyles.pre);
	}
	
	codespan(text) {
		return this.style(super.codespan(text), emailStyles.mono + ' ' + emailStyles.code);
	}
	
	hr() {
		return this.style(super.hr(), 'margin-bottom: 20px; border: none; height: 1px; background-color: rgb(227, 229, 233);');
	}
	
	image(href, title, text) {
		// Preserve Marked's URL handling and escaping, including its plain-text
		// fallback when a configured sanitizer rejects the image URL.
		var html = super.image(href, title, text);
		return html.match(/^<img\s/) ? this.style(html, 'max-width: 75%;') : html;
	}
	
}; // class EmailRenderer

class FancyMailer {
	
	mailerSetup() {
		// Preload the application-owned layout, which updates with the code.
		this.fancyMailTemplate = fs.readFileSync('internal/email-template.html', 'utf8');
		
		// hijack sendMail from user manager to use fancy one instead
		this.usermgr.sendEmail = this.sendFancyMail.bind(this);
	}
	
	loadMailTemplate(name, callback) {
		// Read local overrides first, then use the stock template from the catalog.
		var self = this;
		var file = `conf/emails/${name}.txt`;
		
		fs.readFile( file, 'utf8', function(err, template) {
			if (!err) return callback(null, template);
			
			var stock_template = self.config.getPath('ui.server.emails.' + name);
			if (typeof(stock_template) == 'string') return callback(null, stock_template);
			return callback(err);
		}); // fs.readFile
	}
	
	sendFancyMail(name, args, callback) {
		// send markdown as email
		let self = this;
		if (!callback) callback = function() {};
		
		// make sure we have a from address, if not: log and skip
		if (!this.config.get('email_from')) {
			this.logDebug(3, "Email skipped (from address not set in config).", { name });
			var skip_msg = this.config.getPath('ui.server.misc.email.skipped_no_sender');
			return callback( null, skip_msg, [ [skip_msg, {}] ] );
		}
		
		// add universal args
		if (!args.config) args.config = {};
		if (!args.config.email_from) args.config.email_from = this.config.get('email_from');
		if (!args.config.base_app_url) args.config.base_app_url = this.config.get('base_app_url');
		if (!args.config.client) args.config.client = this.config.get('client');
		
		// set some defaults
		let opts = {};
		opts.template = `conf/emails/${name}.txt`;
		opts.version = this.config.getPath('client.name') + ' v' + this.server.__version;
		var year = (new Date()).getFullYear();
		var company = this.config.getPath('client.company') || 'PixlCore LLC';
		opts.copyright = Tools.sub(this.config.getPath('ui.labels.footer_copyright'), { year, company });
		opts.marked = this.config.getPath('ui.marked_config');
		opts.from = this.config.get('email_from');
		opts.logo_url = this.config.get('base_app_url') + '/' + this.config.getPath('client.logo_url');
		
		// load template
		this.loadMailTemplate( name, function(err, template) { 
			if (err) return callback(err);
			
			// save template html variables for later
			var temp_vars = {};
			template.toString().replace( /<\!--\s*(\w+)\:\s*(.*?)\s*-->\s*/g, function(m_all, m_g1, m_g2) {
				temp_vars[ m_g1.toLowerCase() ] = m_g2.trim();
				return '';
			} );
			
			// user may want a totally custom email body
			// note: args.body can still define its own To/Subject macros, and they will replace the ones being prepended
			if (args.body) {
				template = `<!-- To: ${temp_vars.to} -->\n<!-- Subject: ${temp_vars.subject} -->\n` + args.body;
			}
			
			// Reuse the same macro fallback for directive values and the message body.
			var not_available = self.config.getPath('ui.server.misc.not_available_short');
			var filter = function(value) {
				if ((typeof(value) == 'string') && (value.length == 0)) return not_available;
				else return value;
			};
			
			// Extract directives before expanding macros, so substituted data cannot define new directives.
			let text = template.toString().replace( /<\!--\s*(\w+)\:\s*(.*?)\s*-->\s*/g, function(m_all, m_g1, m_g2) {
				opts[ m_g1.toLowerCase() ] = self.messageSub( m_g2, args, not_available, filter, true ).trim();
				return '';
			} );
			text = self.messageSub( text, args, not_available, filter, true ).trim();
			
			// required fields
			if (!opts.to) return callback( new Error(self.getErrorMessage('email.parameter_required', { field: 'to' })) );
			if (!opts.subject) return callback( new Error(self.getErrorMessage('email.parameter_required', { field: 'subject' })) );
			
			if (self.config.get('email_format') == 'html') {
				// parse button shorthand syntax
				// <!-- Button: View Alert | {{links.alert_url}} -->
				if (opts.button && opts.button.match(/^(.+)\s+\|\s+(https?\:\/\/\S+)$/i)) {
					opts.buttons = [ { class: "primary", title: RegExp.$1, url: RegExp.$2 } ];
					delete opts.button;
				}
				else if (typeof(opts.buttons) == 'string') {
					try { opts.buttons = Tools.sjson.parse(opts.buttons); }
					catch (e) {;}
				}
				
				// compose button html
				opts.buttons_html = '';
				
				if (opts.buttons) opts.buttons.forEach( function(button) {
					if (!button.class) button.class = '';
					
					// Match the standard button variants without a CSS inlining pass.
					var css = emailStyles.button;
					if (/(?:^|\s)secondary(?:\s|$)/.test(button.class)) css += ' background: rgb(40, 167, 69); color: white;';
					else if (/(?:^|\s)primary(?:\s|$)/.test(button.class)) css += ' background: rgb(55, 145, 245); color: white;';
					
					opts.buttons_html += '<div class="right" style="box-sizing: border-box; float: right;"><a class="button ' + button.class + '" href="' + button.url + '" style="box-sizing: border-box; ' + css + ' margin-left: 15px;">' + button.title + '</a></div>';
				} );
				
				// promote first h1 to title if not set
				if (!opts.title && text.trim().match(/^\#\s+(.+)\n/)) {
					opts.title = RegExp.$1;
					text = text.trim().replace(/^\#\s+(.+)\n/, '');
				}
				
				// Use a fresh renderer per message without changing Marked's global
				// defaults or the shared configuration used elsewhere in xyOps.
				opts.markdown = marked.parse(text, { ...opts.marked, renderer: new EmailRenderer() });
				
				// Both the layout and generated Markdown already have inline styles.
				opts.body = self.messageSub( self.fancyMailTemplate, opts, '', null, true );
			}
			else {
				// plain text email (markdown source)
				var footer = Tools.sub(self.config.getPath('ui.server.misc.email.plain_footer'), { version: opts.version, year, company });
				opts.body = text.trim() + "\n\n" + footer + "\n";
			}
			
			let message = '';
			message += "To: " + opts.to + "\n";
			message += "From: " + opts.from + "\n";
			
			// cc and bcc
			if (opts.cc) message += "Cc: " + opts.cc + "\n";
			if (opts.bcc) message += "Bcc: " + opts.bcc + "\n";
			
			// custom mime headers
			if (args.headers) {
				for (let key in args.headers) {
					message += `${key}: ${args.headers[key]}\n`;
				}
			}
			
			message += "Subject: " + opts.subject + "\n\n";
			message += opts.body + "\n";
			
			// optional attachments
			var mail_args = {};
			if (args.attachments) mail_args.attachments = args.attachments;
			
			// send it
			self.logDebug(5, "Sending email to: " + opts.to + ": " + opts.subject);
			self.sendEmail( message, mail_args, callback );
		}); // loadMailTemplate
	}
	
	sendEmail(text, args, callback) {
		// send email with rate limiting
		var self = this;
		if (!callback) { callback = args; args = {}; }
		
		// rate limiting
		let max_emails_per_day = this.config.get('max_emails_per_day') || 0;
		if (max_emails_per_day && (this.getDailyStat('email_sent') >= max_emails_per_day)) {
			return callback( new Error(this.getErrorMessage('email.daily_limit_reached', { limit: max_emails_per_day })) );
		}
		this.updateDailyStat( 'email_sent', 1 );
		
		// optionally swap logo for inline version, or hide it entirely
		// <img src="{{logo_url}}" style="height:40px;">
		if (this.config.get('email_format') == 'html') {
			switch (this.config.get('email_logo') || 'inline') {
				case 'none': 
					text = text.replace(/<img\s+src[^>]+>/, ''); 
				break;
				
				case 'inline':
					if (!args) args = {};
					if (!args.attachments) args.attachments = [];
					var logo_file = 'htdocs/' + this.config.getPath('client.logo_url');
					var cid = 'xyopslogoimage';
					args.attachments.push({
						filename: Path.basename(logo_file),
						path: logo_file,
						cid: cid
					});
					text = text.replace(/<img\s+src[^>]+>/, '<img src="cid:' + cid + '" style="height:40px;">'); 
				break;
			} // switch
		} // html
		
		// construct mailer
		let mail = new PixlMail();
		mail.setOptions( this.config.get('mail_settings') || {} );
		mail.attachLogAgent( this.logger );
		
		var perf_start = performance.now();
		
		// send it
		mail.send( text, args, function(err, body, log) {
			// include elapsed time in debug log
			var elapsed_ms = Math.floor( performance.now() - perf_start ); // this is milliseconds
			if (!log) log = [];
			log.push([ ``, {} ]);
			log.push([ Tools.sub(self.config.getPath('ui.server.misc.email.elapsed_ms'), { elapsed: elapsed_ms }), {} ]);
			
			// waiting a tick because nodemailer's callback is wrapped
			process.nextTick( function() { callback( err, body, log ); } );
		});
	}
	
}; // class FancyMailer

module.exports = FancyMailer;
