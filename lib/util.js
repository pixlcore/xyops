// xyOps Server Utilities
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const Path = require('path');
const fs = require('fs');
const os = require('os');
const cp = require('child_process');
const assert = require("assert");
const async = require("async");
const WebSocket = require('ws');
const Tools = require("pixl-tools");
const jexl = require('jexl');
const sanitizeHtml = require('sanitize-html');

const durationUnits = ['second', 'minute', 'hour', 'day'];
const durationRadices = [60, 60, 24];
const byteUnits = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'];
const binaryByteUnits = ['byte', 'kibibyte', 'mebibyte', 'gibibyte', 'tebibyte'];

function formatDisplayUnit(amount, unit, width, locale) {
	// Format a number and its unit for the requested locale.
	var formatter = new Intl.NumberFormat(locale, {
		style: 'unit', unit, unitDisplay: width, useGrouping: false, maximumFractionDigits: 20
	});
	
	if (amount < 0) {
		// Some plural forms omit the number and its sign, such as the Arabic dual.
		var parts = formatter.formatToParts(amount);
		var text = parts.map( part => part.value ).join('');
		if (parts.some( part => part.type === 'minusSign' )) return text;
		
		var sign = new Intl.NumberFormat(locale).formatToParts(-1).filter( part => part.type !== 'integer' );
		return sign.map( part => part.value ).join('') + text;
	}
	
	return formatter.format(amount === 0 ? 0 : amount);
}

class Util {
	
	jexlSetup() {
		// add our jexl functions
		// Call built-in prototype methods explicitly, so input values cannot
		// override the methods used by these helpers.  Keep type guards as well.
		var self = this;
		
		jexl.addFunction('min', Math.min);
		jexl.addFunction('max', Math.max);
		jexl.addFunction('floor', Math.floor);
		jexl.addFunction('ceil', Math.ceil);
		jexl.addFunction('round', Math.round);
		jexl.addFunction('clamp', Tools.clamp);
		
		jexl.addFunction('bytes', function(value) { return self.formatBytes( parseInt(value) ); } );
		jexl.addFunction('number', function(value) { return (new Intl.NumberFormat()).format(value || 0); } );
		jexl.addFunction('pct', function(value, max, floor) { return Tools.pct( value, max || 100, floor || false ); } );
		jexl.addFunction('integer', function(value) { return parseInt(value) || 0; } );
		jexl.addFunction('float', function(value) { return Tools.shortFloat(value) || 0; } );
		jexl.addFunction('stringify', function(value) { return JSON.stringify(value); } );
		jexl.addFunction('encode', function(value) { return encodeURIComponent(value); } );
		jexl.addFunction('count', function(arr) { return arr ? arr.length : 0; } );
		
		jexl.addFunction('total', function(coll, key) {
			// add up all items in an array, or a specfic sub-key in the array items
			var total = 0;
			if (!Array.isArray(coll)) return 0;
			Array.prototype.forEach.call( coll, item => total += key ? Tools.getPath(item, key) : item );
			return total;
		});
		
		jexl.addFunction('average', function(coll, key) {
			// average all items in an array, or a specfic sub-key in the array items
			var total = 0;
			if (!Array.isArray(coll)) return 0;
			Array.prototype.forEach.call( coll, item => total += key ? Tools.getPath(item, key) : item );
			return total / (coll.length || 1);
		});
		
		jexl.addFunction('find', function(coll, key, value, exact) {
			// Find objects by substring or exact match on the supplied key.
			if (!Array.isArray(coll)) return false;
			return Array.prototype.filter.call( coll, function(item) {
				var item_value = Tools.getPath(item, key);
				if (exact) return item_value === value;
				return String.prototype.includes.call( ''+item_value, value );
			} );
		});
		
		jexl.addFunction('slice', function(coll, start, end) {
			// array slice
			if (!Array.isArray(coll)) return [];
			return Array.prototype.slice.call( coll, start, end );
		});
		
		jexl.addFunction('includes', function(haystack, needle) { 
			// support String.includes and Array.includes
			if (typeof(haystack) == 'string') return String.prototype.includes.call( haystack, needle );
			if (Array.isArray(haystack)) return Array.prototype.includes.call( haystack, needle );
			return false;
		});
		
		jexl.addFunction('match', function(str, pat) { 
			// support String.match
			if ((str === undefined) || (str === null)) return false;
			return !!String.prototype.match.call( String(str), pat );
		});
		
		jexl.addFunction('server', function(id) {
			// convert server ID to custom label or hostname (online servers only)
			if (self.servers[id]) return self.servers[id].title || self.servers[id].hostname;
			else if (self.serverCache[id]) return self.serverCache[id].title || self.serverCache[id].hostname;
			else return id;
		});
		
		jexl.addFunction('event', function(id) {
			// convert event ID or job ID into event title
			var event = Tools.findObject(self.events, { id });
			if (event) {
				return event.title;
			}
			else if (self.activeJobs[id] && self.activeJobs[id].event) {
				event = Tools.findObject(self.events, { id: self.activeJobs[id].event });
				return event ? event.title : undefined;
			}
		});
		
		jexl.addFunction('menu', function(menu_id, item_id) {
			// lookup menu item title from UI catalog
			// returns raw item_id if not found
			var menu = self.config.getPath('ui.menus.' + menu_id);
			if (!menu) return item_id;
			
			var item = Tools.findObject(menu, { id: item_id } );
			if (!item) return item_id;
			
			return item.title;
		});
	}
	
	messageSub(text, data, undef = "", filter = null, single_pass = false) {
		// Expand macros recursively by default for existing templates.  Callers
		// handling untrusted values can request one pass to avoid evaluating any
		// macros introduced by a substitution.
		var ebrake = 0;
		var orig_text = text;
		
		// Allow an explicit marker anywhere to disable expansion for the entire string.
		if (text.match(/\b(XY_NO_EXP)\b/)) return text;
		
		while (text.match(/\{\{(.+?)\}\}/)) {
			ebrake++; if (ebrake >= 32) return text;
			
			text = text.replace(/\{\{(.+?)\}\}/g, function(m_all, m_g1) {
				var value = '';
				try { value = jexl.evalSync( m_g1, data ); }
				catch (err) { value = '(ERROR: ' + err + ')'; }
				if (value === undefined) value = undef;
				if (filter) value = filter(value);
				if (typeof(value) == 'object') value = JSON.stringify(value).replace(/\{\{(.+?)\}\}/g, '$1');
				return value;
			});
			
			// A one-pass caller treats any newly inserted macro as plain text.
			if (single_pass) break;
			
			// Stop before a second pass if substituted text adds this marker.
			if (text.match(/\b(XY_NO_EXP)\b/)) return orig_text;
		}
		
		return text;
	}
	
	sanitizeMarkdown(md) {
		// only strip html tags that would "render" in a browser -- avoid false positives
		return String(md)
			.replace(/<\s*(script|style|template|iframe|object|embed)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
			.replace(/<!--[\s\S]*?-->|<![^>]*>|<\?[^>]*\?>/g, '')
			.replace(/<\/?[A-Za-z][A-Za-z0-9:-]*(?:\s+(?:"[^"]*"|'[^']*'|[^'"<>])*)?\s*\/?>/g, '');
	}
	
	cleanFilename(filename) {
		// clean up filename, converting all but safe characters to underscores
		return filename.replace(/[^\w\-\+\.\,\s\(\)\[\]\{\}\'\"\!\&\^\%\$\#\@\*\?\~]+/g, '_');
	}
	
	cleanURLFilename(filename) {
		// clean filename for use in URLs, convert bad chars to underscores, and convert to lower-case
		return filename.replace(/[^\w\-\.]+/g, '_').toLowerCase();
	}
	
	cleanEnv() {
		// make copy and strip sensitive keys from env, for passing to plugin processes
		var env = Tools.copyHash(process.env);
		
		for (var key in env) {
			if (key.match(/^XYOPS_/)) delete env[key];
		}
		
		return env;
	}
	
	toTitleCase(str) {
		// capitalize each word
		return str.toLowerCase().replace(/\b\w/g, function (txt) { return txt.toUpperCase(); });
	}
	
	isArrayDiff(a, b) {
		// determine array difference using sort/SHA256 method
		// i.e. arrays may have same items in different order (not considered diff)
		if (!a) a = []; else a = JSON.parse(JSON.stringify(a)).sort();
		if (!b) b = []; else b = JSON.parse(JSON.stringify(b)).sort();
		return( Tools.digestHex(JSON.stringify(a)) != Tools.digestHex(JSON.stringify(b)) );
	}
	
	mergeConcatInto(a, b) {
		// like Tools.mergeHashInto, but adds array concat
		for (var key in b) {
			if (Array.isArray(a[key]) && Array.isArray(b[key])) {
				a[key] = a[key].concat( b[key] );
			}
			else {
				a[key] = b[key];
			}
		}
	}
	
	stringValue(thing) {
		// coerce thing into string, but null/undefined become empty
		if (typeof(thing) == 'undefined') thing = '';
		else if (thing === null) thing = '';
		return '' + thing;
	}
	
	encodeEntities(text) {
		// Simple entitize function for composing XML
		return String(text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
	}
	
	checkNumberRange(value, range) {
		// check number value vs. range string (MIN-MAX/STEP)
		var matches = String(range).replace(/\s+/g, '').match(/^(-?\d*\.?\d+)-(-?\d*\.?\d+)\/(any|-?\d*\.?\d+)$/i);
		if (!matches) return null;
		
		value = parseFloat(value);
		var min = parseFloat(matches[1]);
		var max = parseFloat(matches[2]);
		var step = matches[3].toLowerCase();
		
		// basic range check
		if (!Number.isFinite(value) || (value < min) || (value > max)) return false;
		
		// any step allowed
		if (step === 'any') return true;
		
		var step_num = parseFloat(step);
		
		// Integer steps from an integer minimum require exact integer values.
		if (Number.isInteger(min) && Number.isInteger(step_num)) {
			return Number.isInteger(value) && (((value - min) % step_num) === 0);
		}
		
		// avoid floating point precision issues
		const epsilon = 0.0000001;
		const offset = (value - min) / step_num;
		
		return Math.abs(offset - Math.round(offset)) < epsilon;
	}
	
	getDefaultUserPrivileges() {
		// get copy of default user privs, but remove any false keys
		var privs = Tools.copyHash( this.config.get('default_user_privileges') || {} );
		for (var key in privs) { if (!privs[key]) delete privs[key]; }
		return privs;
	}
	
	getDefaultUserPreferences() {
		// get copy of stock user prefs, merged with custom user prefs
		return Tools.mergeHashes( this.config.getPath('ui.default_user_prefs'), this.config.get('default_user_prefs') );
	}
	
	getLocalBaseURL() {
		// get base app url using localhost and web server port
		var hostname = this.config.get('local_api_hostname') || 'localhost';
		return `http://${hostname}:` + this.web.config.get('port');
	}
	
	collect(name, ...args) {
		// enhancement to EventEmitter: collect a value from all listeners
		return this.listeners(name).map( func => func(...args) );
	}
	
	getMarketplaceConfig() {
		// get marketplace config or return defaults
		var marketplace = this.config.get('marketplace') || {};
		
		marketplace.enabled = marketplace.enabled ?? true;
		marketplace.metadata_url = marketplace.metadata_url || 'https://raw.githubusercontent.com/pixlcore/xyops-marketplace/refs/heads/main/marketplace.json';
		marketplace.repo_url_template = marketplace.repo_url_template || 'https://raw.githubusercontent.com/[id]/refs/tags/[version]/[filename]';
		marketplace.product_releases_url = marketplace.product_releases_url || 'https://api.github.com/repos/[id]/releases?per_page=50';
		marketplace.ttl = marketplace.ttl ?? 3600;
		
		return marketplace;
	}
	
	getMarketplaceMetadata(callback) {
		// load marketplace metadata or use cache if fresh
		var self = this;
		var marketplace = this.getMarketplaceConfig();
		var cache_file = Path.join( this.config.get('temp_dir'), 'marketplace.json' );
		
		// use cached marketplace metadata, or fetch from origin if stale
		fs.stat( cache_file, function(err, stats) {
			if (err || (stats.mtimeMs / 1000 < Tools.timeNow() - marketplace.ttl)) {
				// fetch from origin
				self.logAPI(5, "Fetching marketplace metadata from origin: " + marketplace.metadata_url);
				self.request.json( marketplace.metadata_url, false, { retries: 8, retryDelay: 50 }, function(err, resp, metadata, perf) {
					if (err) return callback( new Error(self.getErrorMessage('marketplace.metadata_fetch_failed', { url: marketplace.metadata_url, error: String(err) })) );
					
					Tools.writeFileAtomic( cache_file, JSON.stringify(metadata), function(err) {
						if (err) return callback( new Error(self.getErrorMessage('cache_file.write_failed', { file: cache_file, error: String(err) })) );
						callback(null, metadata);
					}); // writeFileAtomic
				} ); // request.json
				return;
			} // err or stale
			
			// use cached file
			fs.readFile( cache_file, 'utf8', function(err, contents) {
				if (err) return callback( new Error(self.getErrorMessage('cache_file.read_failed', { file: cache_file, error: String(err) })) );
				var metadata = null;
				
				try { metadata = Tools.sjson.parse(contents); }
				catch (err) { return callback( new Error(self.getErrorMessage('cache_file.parse_failed', { file: cache_file, error: String(err) })) ); }
				
				callback(null, metadata);
			} ); // fs.readFile
		} ); // fs.stat
	}
	
	updateRoles() {
		// when roles are updated, we need to re-eval all active user sockets,
		// to see if they need their admin flag flipped
		var self = this;
		var online_users = {};
		if (this.shut) return;
		
		// latter needs to prevail on parallel runs
		var update_id = this.updatingRoles = Tools.generateShortID();
		
		// first, gather list of unique users who are connected
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.user) {
				online_users[ socket.username ] = 1;
			} // user's socket
		} // foreach socket
		
		// early return if no one is online
		if (!Tools.firstKey(online_users)) {
			delete this.updatingRoles;
			return;
		}
		
		// load all users so we can redist stubs to connected users
		this.loadAllUsers( function(err, all_users) {
			if (self.updatingRoles !== update_id) return; // superseded
			delete self.updatingRoles;
			
			if (err) return; // should never happen
			
			all_users.filter( user => !!online_users[user.username] ).forEach( function(user) {
				var username = user.username;
				var computed = self.getComputedUser(user);
				
				for (var id in self.sockets) {
					var socket = self.sockets[id];
					if (socket.auth && socket.user && (socket.username == username)) {
						socket.admin = !!(computed.privileges.admin);
						socket.computed = computed;
						
						// push update of all data that may be changed by user category/group limits
						socket.send( 'update', {
							activeJobs: self.getUserLimitedActiveJobs(computed),
							activeAlerts: self.getUserLimitedActiveAlerts(computed),
							serverCache: self.getUserLimitedCachedServers(computed),
							servers: self.getUserLimitedActiveServers(computed),
							groups: self.getUserLimitedGroups(computed),
							categories: self.getUserLimitedCategories(computed),
							events: self.getUserLimitedEvents(computed),
							users: self.getUserLimitedUsers(computed, all_users)
						} );
					} // user socket
				} // foreach socket
			} ); // foreach user
		} ); // loadAllUsers
	}
	
	loadMultipleUsers(usernames, callback) {
		// load multiple users and/or roles for action use
		// DO NOT FAIL if one or more users are nonexistent (holes are removed from response)
		var self = this;
		var records = {};
		
		// create array of paths to user records
		var keys = [];
		for (var idx = 0, len = usernames.length; idx < len; idx++) {
			keys.push( 'users/' + this.usermgr.normalizeUsername(usernames[idx]) );
		}
		
		async.eachLimit(keys, this.storage.concurrency, 
			function(key, callback) {
				// iterator for each key
				self.storage.get(key, function(err, data) {
					if (err) return callback(); // ignore errors
					records[key] = data;
					callback();
				} );
			}, 
			function() {
				// sort records into array of values ordered by keys
				var users = [];
				for (var idx = 0, len = keys.length; idx < len; idx++) {
					if (records[keys[idx]]) users.push( records[keys[idx]] );
				}
				
				callback(null, users);
			}
		); // eachLimit
	}
	
	loadAllUsers(callback) {
		// load all users
		var self = this;
		
		this.storage.listGet( 'global/users', 0, 0, function(err, stubs, list) {
			if (err) return callback(err);
			self.loadMultipleUsers( stubs.map( stub => stub.username ), callback );
		}); // storage.listGet
	}
	
	redactUser(user) {
		// Shallow-copy a user for responses, socket updates and activity logs.
		// Keep profile data, preferences and custom properties, but remove credentials,
		// recovery keys, lockout state and password recovery throttle counters.
		// Preserve force_password_change, which the login UI needs to prompt the user.
		return Tools.copyHashRemoveKeys( user, {
			password: 1,
			salt: 1,
			recovery_key: 1,
			force_password_reset: 1,
			fl_count: 1,
			fl_date_code: 1,
			fp_count: 1,
			fp_date_code: 1
		} );
	}
	
	smartSub(text, data = {}, undef = "", filter = null) {
		// Add the catalog to a fresh context and expand the template once.
		var context = { ...data, ui: this.config.getPath('ui') };
		return this.messageSub(text, context, undef, filter, true);
	}
	
	getErrorMessage(id, args) {
		// get localized error message with arg substitution
		return Tools.sub( this.config.getPath('ui.server.errors.' + id), args, true ) || (this.config.getPath('ui.server.errors.unknown') + id);
	}
	
	getActivityMessage(id, args) {
		// get localized activity message with arg substitution
		return Tools.sub( this.config.getPath('ui.server.activity.' + id), args, true ) || (this.config.getPath('ui.server.activity.unknown') + id);
	}
	
	getJobMetaMessage(id, args = {}) {
		// get localized job meta log message with arg substitution
		var template = this.config.getPath('ui.server.logs.jobs.' + id);
		if (!template) return this.config.getPath('ui.server.logs.jobs.unknown') + id;
		return this.smartSub(template, args);
	}
	
	formatDuration(seconds, { abbrev = false, noSecondary = false, locale } = {}) {
		// Convert a number of seconds to a localized duration.  Returns a string.
		// Replaces Tools.getTextFromSeconds()
		// Floor first and show at most two adjacent units, with days as the largest unit.
		seconds = Math.floor(seconds);
		var amount = Math.abs(seconds);
		var secondary = 0;
		var unit = 0;
		
		while ((unit < durationRadices.length) && (amount >= durationRadices[unit])) {
			var radix = durationRadices[unit];
			secondary = amount % radix;
			amount = Math.floor(amount / radix);
			unit++;
		}
		
		var width = abbrev ? 'short' : 'long';
		var primary = formatDisplayUnit(seconds < 0 ? -amount : amount, durationUnits[unit], width, locale);
		if (!secondary || noSecondary) return primary;
		
		var remainder = formatDisplayUnit(secondary, durationUnits[unit - 1], width, locale);
		return new Intl.ListFormat(locale, { type: 'unit', style: width }).format([primary, remainder]);
	}
	
	formatBytes(bytes, { precision = 10, base = 1024, locale, binaryUnits } = {}) {
		// Convert a byte count to a localized size.  Returns a string.
		// Replaces Tools.getTextFromBytes()
		// Floor at each step, using the precision multiplier (10 for tenths, 100 for hundredths).
		bytes = Math.floor(bytes);
		precision = precision || 10;
		base = base || 1024;
		var unit = 0;
		
		while ((bytes >= base) && (unit < byteUnits.length - 1)) {
			bytes = Math.floor( (bytes / base) * precision ) / precision;
			unit++;
		}
		
		if ((base == 1024) && unit) {
			// Intl has decimal byte units. Use catalog templates for KiB, MiB, GiB and TiB.
			// A caller with an explicit locale can supply that locale's binary unit templates.
			var templates = binaryUnits || this.config.getPath('ui.labels.units.binary_bytes');
			var amount = new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 20 }).format(bytes);
			return Tools.sub(templates[binaryByteUnits[unit]], { amount }, true);
		}
		
		return formatDisplayUnit(bytes, byteUnits[unit], unit ? 'short' : 'long', locale);
	}
	
	updateConfigOverrides(overrides, callback) {
		// update config overrides in memory and on disk
		var self = this;
		var secret_key = this.config.get('secret_key');
		var co_file = this.config.get('config_overrides_file');
		
		if (!callback) callback = function() {};
		if (!co_file) return callback(); // sanity
		
		this.logDebug(5, "Updating config overrides", { keys: Object.keys(overrides) } );
		
		// we may need to create it
		if (!this.server.configOverrides) this.server.configOverrides = {};
		
		// update config copy in memory
		for (var key in overrides) {
			this.server.config.setPath(key, overrides[key]);
			this.server.configOverrides[key] = overrides[key];
		}
		
		// Data Migration: xyOps v1.0.90
		// Remove legacy `db_maint.` key prefixes (replaced with single top-level `db_maint` key).
		if (overrides.db_maint) Object.keys(this.server.configOverrides).filter( key => !!key.match(/^db_maint\.\S+$/) ).forEach( key => {
			delete self.server.configOverrides[key];
		} );
		
		// let all peers know (if we are master)
		if (this.master && this.peers?.length) {
			// encrypt overrides for peer transport
			var record = this.encryptSecret( this.server.configOverrides, secret_key );
			
			this.peers.forEach( function(peer) {
				if (!peer.socket) return;
				peer.socket.send('configOverrides', record);
			});
		} // master
		
		// save file to disk
		var opts = {};
		if (!this.server.debug) opts.mode = 0o600;
		Tools.writeFileAtomic( co_file, JSON.stringify(this.server.configOverrides, null, "\t") + "\n", opts, function(err) {
			if (!err) self.server.coCheckTime = 0;
			callback(err);
		} );
	}
	
	convertCronicleDataFile(opts, callback) {
		// convert cronicle export file to xyops compatible file in place
		var self = this;
		var { temp_file, report, job, user } = opts;
		var out_file = Path.join( os.tmpdir(), 'xyops-cronicle-temp-' + Tools.generateShortID() + '.txt' );
		var now = Tools.timeNow(true);
		var default_tz = this.config.get('tz') || Intl.DateTimeFormat().resolvedOptions().timeZone;
		var priv_list = this.config.getPath('ui.privilege_list');
		var ui = this.config.getPath('ui.server.misc.cronicle_import');
		var hooks = [];
		var hook_template = {
			"id": "",
			"title": "",
			"enabled": true,
			"url": "",
			"method": "POST",
			"headers": [
				{ "name": "Content-Type", "value": "application/json" },
				{ "name": "User-Agent", "value": "xyOps/WebHook" }
			],
			"body": "{\n\t\"text\": \"{{text}}\",\n\t\"content\": \"{{text}}\",\n\t\"message\": \"{{text}}\"\n}",
			"timeout": 30,
			"retries": 0,
			"follow": false,
			"ssl_cert_bypass": false,
			"notes": ui.web_hook_notes,
			"icon": "",
			"username": "",
			"modified": now,
			"created": now
		};
		
		this.logDebug(6, "Converting Cronicle data file: " + temp_file);
		
		// write file header
		fs.appendFileSync( out_file, [
			`# xyOps Data Export v1.0`,
			`# Hostname: ${os.hostname()}`,
			`# Date/Time: ${(new Date()).toString()}`,
			`# Format: NDJSON`
		].join("\n") + "\n\n");
		
		var appendData = function(data) {
			// append data to file
			fs.appendFileSync( out_file, JSON.stringify(data) + "\n" );
		};
		
		var appendList = function(data) {
			// append list header to file, with pre-delete cmd
			appendData({ "cmd": "listDelete", "args": [data.key, false] });
			appendData(data);
		};
		
		var addHook = function(overrides) {
			// add web hook to be list-ified at the end
			var hook = Tools.mergeHashes( Tools.copyHash(hook_template, true), overrides );
			
			// extract inline URL headers and add as real headers
			hook.url = hook.url.replace(/\s*\[header\:\s*([\w\-]+)\:\s*([^\]]+)\]/ig, function(m_all, m_g1, m_g2) {
				var header = Tools.findObject( hook.headers, { name: m_g1 } );
				if (header) header.value = m_g2;
				else hook.headers.push({ name: m_g1, value: m_g2 });
				return '';
			}).trim();
			
			hooks.push(hook);
		};
		
		var convertPrivs = function(user) {
			// convert cronicle privs to xyops, inc. cat and grp restrictions
			if (!user.privileges) user.privileges = {};
			var old_privs = user.privileges;
			
			user.privileges = {};
			var new_privs = user.privileges;
			
			if (old_privs.admin) {
				new_privs.admin = true;
				return;
			}
			
			for (var key in old_privs) {
				if (old_privs[key] && Tools.findObject(priv_list, { id: key })) new_privs[key] = true;
			}
			
			// some priv ids have been renamed
			if (old_privs.run_events) new_privs.run_jobs = true;
			if (old_privs.abort_events) new_privs.abort_jobs = true;
			
			// category restrictions
			if (old_privs.cat_limit) {
				user.categories = [];
				for (var key in old_privs) {
					if ((key != 'cat_limit') && key.match(/^cat_(\w+)$/)) {
						user.categories.push( RegExp.$1 );
					}
				}
			}
			
			// group restrictions
			if (old_privs.grp_limit) {
				user.groups = [];
				for (var key in old_privs) {
					if ((key != 'grp_limit') && key.match(/^grp_(\w+)$/)) {
						user.groups.push( RegExp.$1 );
					}
				}
			}
		}; // convertPrivs
		
		var convertUser = function(key, value) {
			// convert single user
			var user = Tools.mergeHashes( self.getDefaultUserPreferences(), value );
			user.roles = [];
			convertPrivs( user );
			appendData({ key, value: user });
		}; // convertUser
		
		var convertAPIKeyPage = function(key, value) {
			// convert list page of api keys
			value.items.forEach( function(api_key, idx) {
				// {"privileges":{"admin":1},"key":"****","active":"1","title":"test","description":"test","id":"klpbl6fqh01","username":"admin","modified":1700767704,"created":1700767704}
				// Cronicle stores plaintext keys.  Match xyOps key creation by salting
				// with the existing ID, and retain only the hash and a display mask.
				var plain_key = api_key.key;
				api_key.key = Tools.digestHex( plain_key + api_key.id, 'sha256' );
				api_key.mask = plain_key.substring(0, 4) + ('*').repeat(8) + plain_key.substring(plain_key.length - 4);
				
				if (typeof(api_key.active) == 'string') { api_key.active = parseInt(api_key.active); }
				api_key.roles = [];
				api_key.revision = 1;
				convertPrivs( api_key );
			});
			
			appendData({ key, value });
		}; // convertAPIKeyPage
		
		var convertPluginPage = function(key, value) {
			// convert list page of plugins
			value.items.forEach( function(plugin) {
				// built-in http plugin's id has changed since cronicle
				if (plugin.id == 'urlplug') plugin.id = 'httpplug';
				
				// look for built-in plugin, inherit props if found
				var xyplug = Tools.findObject( self.plugins, { id: plugin.id } );
				if (xyplug) Tools.mergeHashInto( plugin, xyplug );
				
				plugin.type = 'event';
				plugin.revision = 1;
				plugin.icon = '';
				plugin.kill = 'parent';
				
				// plugins may be copies of old cronicle defaults -- map commands as necessary
				switch (plugin.command) {
					case 'bin/shell-plugin.js': plugin.command = '[shell-plugin]'; break;
					case 'bin/test-plugin.js': plugin.command = '[test-plugin]'; break;
					case 'bin/http-plugin.js': plugin.command = '[http-plugin]'; break;
				}
			} );
			
			appendData({ key, value });
		}; // convertPluginPage
		
		var convertCategoryPage = function(key, value) {
			// convert list page of categories
			value.items.forEach( function(cat, idx) {
				cat.enabled = !!cat.enabled;
				cat.sort_order = idx;
				cat.notes = cat.description; delete cat.description;
				cat.icon = '';
				cat.color = cat.color || 'plain';
				cat.limits = [];
				cat.actions = [];
				cat.revision = 1;
				
				if (cat.max_children) {
					cat.limits.push({ "type": "job", "enabled": true, "amount": cat.max_children });
					delete cat.max_children;
				}
				if (cat.log_max_size) {
					cat.limits.push({ "type": "log", "enabled": true, "amount": cat.log_max_size });
					delete cat.log_max_size;
				}
				if (cat.cpu_limit) {
					cat.limits.push({ "type": "cpu", "enabled": true, "amount": cat.cpu_limit, "duration": cat.cpu_sustain || 0 });
					delete cat.cpu_limit;
					delete cat.cpu_sustain;
				}
				if (cat.memory_limit) {
					cat.limits.push({ "type": "mem", "enabled": true, "amount": cat.memory_limit, "duration": cat.memory_sustain || 0 });
					delete cat.memory_limit;
					delete cat.memory_sustain;
				}
				if (cat.notify_success) {
					cat.actions.push({ "enabled": true, "type": "email", "condition": "success", "users": [], "email": cat.notify_success });
					delete cat.notify_success;
				}
				if (cat.notify_fail) {
					cat.actions.push({ "enabled": true, "type": "email", "condition": "error", "users": [], "email": cat.notify_fail });
					delete cat.notify_fail;
				}
				if (cat.web_hook) {
					var hook_id = Tools.generateShortID('w');
					addHook({ id: hook_id, title: Tools.sub(ui.web_hook_title, { title: String(cat.title) }), url: cat.web_hook, username: cat.username });
					cat.actions.push({ "enabled": true, "type": "web_hook", "condition": "complete", "web_hook": hook_id, "text": "" });
					delete cat.web_hook;
				}
			}); // foreach item
			appendData({ key, value });
		}; // convertCategoryPage
		
		var convertGroupPage = function(key, value) {
			// convert list page of groups
			value.items.forEach( function(group, idx) {
				// {"id":"maingrp","title":"Main Group","regexp":"m2ni","master":1}
				// {"id":"main","title":"Main Group","hostname_match":".+","sort_order":0,"username":"admin","modified":1754365754,"created":1754365754,"revision":1}
				group.hostname_match = group.regexp; delete group.regexp;
				group.sort_order = idx;
				group.icon = '';
				group.username = user.username;
				group.created = now;
				group.modified = now;
				group.revision = 1;
			} );
			appendData({ key, value });
		}; // convertGroupPage
		
		var convertEventPage = function(key, value) {
			// convert list page of events
			value.items.forEach( function(event, idx) {
				// event.enabled means different things in cronicle vs. xyops:
				// - in cronicle it means "scheduler disabled but manual runs still okay"
				// - in xyops it means "fully disabled in every way"
				var enabled = !!event.enabled;
				event.enabled = true;
				event.icon = '';
				event.limits = [];
				event.actions = [];
				event.triggers = [{ "type": "manual", "enabled": true }];
				event.fields = [];
				event.revision = 1;
				
				// built-in http plugin's id has changed since cronicle
				if (event.plugin == 'urlplug') event.plugin = 'httpplug';
				
				// convert timing to schedule trigger
				if (event.timing) {
					var timing = event.timing;
					timing.enabled = enabled;
					timing.type = 'schedule';
					if (event.timezone && (event.timezone != default_tz)) {
						timing.timezone = event.timezone;
					}
					event.triggers.push(timing);
				}
				delete event.timing;
				delete event.timezone;
				
				// cronicle events may target a server by its hostname
				var server = Tools.findObject( self.servers, { hostname: event.target } );
				if (server) event.targets = [ server.id ];
				else event.targets = [ event.target ];
				delete event.target;
				
				if (event.timeout) {
					event.limits.push({ "type": "time", "enabled": true, "duration": event.timeout });
					delete event.timeout;
				}
				if (event.catch_up) {
					event.triggers.push({ "type": "catchup", "enabled": true });
					delete event.catch_up;
				}
				if (event.retries) {
					event.limits.push({ "type": "retry", "enabled": true, "amount": event.retries, "duration": event.retry_delay || 0 });
					delete event.retries;
					delete event.retry_delay;
				}
				if (event.queue && event.queue_max) {
					event.limits.push({ "type": "queue", "enabled": true, "amount": event.queue_max });
					delete event.queue;
					delete event.queue_max;
				}
				if (event.chain) {
					event.actions.push({ condition: 'success', type: 'run_event', event_id: event.chain, enabled: true });
					delete event.chain;
				}
				if (event.chain_error) {
					event.actions.push({ condition: 'error', type: 'run_event', event_id: event.chain_error, enabled: true });
					delete event.chain_error;
				}
				if (event.max_children) {
					event.limits.push({ "type": "job", "enabled": true, "amount": event.max_children });
					delete event.max_children;
				}
				if (event.log_max_size) {
					event.limits.push({ "type": "log", "enabled": true, "amount": event.log_max_size });
					delete event.log_max_size;
				}
				if (event.cpu_limit) {
					event.limits.push({ "type": "cpu", "enabled": true, "amount": event.cpu_limit, "duration": event.cpu_sustain || 0 });
					delete event.cpu_limit;
					delete event.cpu_sustain;
				}
				if (event.memory_limit) {
					event.limits.push({ "type": "mem", "enabled": true, "amount": event.memory_limit, "duration": event.memory_sustain || 0 });
					delete event.memory_limit;
					delete event.memory_sustain;
				}
				if (event.notify_success) {
					event.actions.push({ "enabled": true, "type": "email", "condition": "success", "users": [], "email": event.notify_success });
					delete event.notify_success;
				}
				if (event.notify_fail) {
					event.actions.push({ "enabled": true, "type": "email", "condition": "error", "users": [], "email": event.notify_fail });
					delete event.notify_fail;
				}
				if (event.web_hook) {
					var hook_id = Tools.generateShortID('w');
					addHook({ id: hook_id, title: Tools.sub(ui.web_hook_title, { title: String(event.title) }), url: event.web_hook, username: event.username });
					event.actions.push({ "enabled": true, "type": "web_hook", "condition": "complete", "web_hook": hook_id, "text": "" });
					delete event.web_hook;
				}
				
				// convert multiplex to workflow
				if (event.multiplex) {
					event.type = 'workflow';
					var workflow = event.workflow = {};
					workflow.nodes = [];
					workflow.connections = [];
					
					var mplex_node = {
						id: Tools.generateShortID('n'),
						type: "controller",
						x: 250,
						y: 100,
						data: {
							controller: "multiplex",
							stagger: event.stagger || 0,
							continue: 100
						}
					};
					
					var job_node = {
						id: Tools.generateShortID('n'),
						type: "job",
						x: 500,
						y: 0,
						data: {
							label: "",
							icon: "",
							category: event.category,
							targets: event.targets,
							algo: event.algo,
							plugin: event.plugin,
							params: event.params
						}
					};
					
					event.triggers.forEach( function(trigger, idx) {
						var trig_node = {
							id: Tools.generateShortID('n'),
							type: "trigger",
							x: 0,
							y: (event.triggers.length == 1) ? 100 : (50 + (idx * 128))
						};
						workflow.nodes.push(trig_node);
						trigger.id = trig_node.id;
						workflow.connections.push({
							id: Tools.generateShortID('c'),
							source: trig_node.id,
							dest: mplex_node.id
						});
					} );
					
					workflow.nodes.push(mplex_node);
					workflow.nodes.push(job_node);
					
					workflow.connections.push({
						id: Tools.generateShortID('c'),
						source: mplex_node.id,
						dest: job_node.id
					});
					
					delete event.targets;
					delete event.algo;
					delete event.plugin;
					delete event.params;
					
					event.plugin = "_workflow";
				} // multiplex workflow
				
				delete event.multiplex;
				delete event.stagger;
			}); // foreach event
			
			appendData({ key, value });
		}; // convertEventPage
		
		Tools.fileEachLine( temp_file, { buffer_size: 32 * 1024 },
			function(line, callback) {
				if (!line.match(/^(\w[\w\-\.\/]*)\s+\-\s+(\{.+\})\s*$/)) return callback();
				var key = RegExp.$1;
				var json_raw = RegExp.$2;
				var value = null;
				
				try { value = Tools.sjson.parse(json_raw); }
				catch (err) {
					return callback( new Error(self.getErrorMessage('import.cronicle_parse_failed', { error: String(err) })) );
				}
				
				try {
					if (key.match(/^users\//)) convertUser(key, value);
					else if (key.match(/^global\/users/)) appendList({ key, value }); // passthru
					else if (key.match(/^global\/plugins$/)) appendList({ key, value }); // passthru
					else if (key.match(/^global\/plugins\/\-?\d+$/)) convertPluginPage(key, value);
					else if (key.match(/^global\/categories$/)) appendList({ key, value }); // passthru
					else if (key.match(/^global\/categories\/\-?\d+$/)) convertCategoryPage(key, value);
					else if (key.match(/^global\/server_groups$/)) appendList({ key: 'global/groups', value }); // rename
					else if (key.match(/^global\/server_groups\/(\-?\d+)$/)) convertGroupPage('global/groups/' + RegExp.$1, value);
					else if (key.match(/^global\/schedule$/)) appendList({ key: 'global/events', value }); // rename
					else if (key.match(/^global\/schedule\/(\-?\d+)$/)) convertEventPage('global/events/' + RegExp.$1, value);
					else if (key.match(/^global\/api_keys$/)) appendList({ key, value }); // passthru
					else if (key.match(/^global\/api_keys\/\-?\d+$/)) convertAPIKeyPage(key, value);
				}
				catch (err) {
					return callback( err );
				}
				
				callback();
			},
			function(err) {
				if (err) return callback( new Error(self.getErrorMessage('import.cronicle_failed', { error: String(err) })) );
				
				// add hooks as storage list
				if (hooks.length) {
					// preserve sample hook
					addHook({ "id": "example_hook", "title": ui.example_hook_title, "url": "https://httpbin.org/post", "notes": ui.example_hook_notes, "username": "admin" });
					
					var total_hooks = hooks.length;
					var pages = [];
					
					while (hooks.length > 0) {
						var page = { type: 'list_page', items: [] };
						while (hooks.length && (page.items.length < 100)) { page.items.push( hooks.shift() ); }
						pages.push(page);
					}
					
					appendList({ key: 'global/web_hooks', value: {"page_size":100, "first_page":0, "last_page":pages.length - 1, "length":total_hooks, "type":"list"} });
					pages.forEach( function(page, idx) { appendData({ key: 'global/web_hooks/' + idx, value: page }); } );
				}
				
				// tag end of file
				fs.appendFileSync( out_file, "\n# End of file\n" );
				
				// rename new file over original
				fs.rename( out_file, temp_file, callback );
			}
		); // fileEachLine
	}
	
}; // class Util

module.exports = Util;
