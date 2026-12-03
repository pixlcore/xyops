// xyOps Marketplace Release Note Tests
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const assert = require('node:assert/strict');
const fs = require('fs');
const Path = require('path');
const vm = require('vm');
const Util = require('../../lib/util.js');

function createMarketplace(current) {
	// Load the actual browser helpers, Markdown renderer and Marketplace class.
	// Only unrelated UI startup hooks need stubs; no browser or server is needed.
	var context = vm.createContext({
		Page: { PageUtils: class {} },
		config: { ui: { marked_config: { mangle: false, headerIds: false } } },
		marked: require('marked'),
		CodeMirror: { defineMode() {} },
		$: { fn: {} }
	});
	[ 'htdocs/js/common/tools.js', 'htdocs/js/utils.js', 'htdocs/js/pages/admin/Marketplace.class.js' ].forEach( function(file) {
		var filename = Path.join(__dirname, '../..', file);
		vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename });
	} );
	
	var page = new context.Page.Marketplace();
	page.product = { id: 'example/plugin', versions: ['v3', 'v2', 'v1', 'v0'] };
	page.installed = current ? { marketplace: { version: current } } : null;
	return page;
}

function headings(html) {
	// Read the rendered release headings to verify both inclusion and order.
	return Array.from(html.matchAll(/<section class="mkt_release"><h3>(.*?)<\/h3>/g), match => match[1]);
}

const releases = [
	{ tag_name: 'v1', body: 'Installed release.' },
	{ tag_name: 'v3', body: '**Newest changes.**' },
	{ tag_name: 'unlisted', body: 'Not a Marketplace version.' },
	{ tag_name: 'v0', body: 'Older release.' },
	{ tag_name: 'v2', body: 'Intermediate changes.' }
];

exports.tests = [
	
	async function test_marketplace_upgrade_notes(test) {
		// GitHub's ordering and unlisted releases must not change the range.
		var page = createMarketplace('v1');
		var html = page.getProductReleaseNotes('v3', releases);
		assert.deepEqual(headings(html), ['v3', 'v2']);
		assert.match(html, /<strong>Newest changes\.<\/strong>/);
		assert.match(html, /Intermediate changes\./);
		assert.doesNotMatch(html, /Installed release|Older release|Not a Marketplace version|unavailable/);
		assert.deepEqual(headings(page.getProductReleaseNotes('v2', releases)), ['v2']);
	},
	
	async function test_marketplace_first_install_notes(test) {
		// First installs show only the selected tag, even with lots of history.
		var page = createMarketplace();
		assert.deepEqual(headings(page.getProductReleaseNotes('v3', releases)), ['v3']);
		assert.deepEqual(headings(page.getProductReleaseNotes('v2', releases)), ['v2']);
	},
	
	async function test_marketplace_reinstall_downgrade_notes(test) {
		// Reinstalling or going backwards should not collect upgrade notes.
		var page = createMarketplace('v2');
		assert.deepEqual(headings(page.getProductReleaseNotes('v2', releases)), ['v2']);
		assert.deepEqual(headings(page.getProductReleaseNotes('v0', releases)), ['v0']);
	},
	
	async function test_marketplace_unknown_installed_notes(test) {
		// Unknown installed tags cannot establish a range, including non-semver tags.
		var page = createMarketplace('custom-build');
		var html = page.getProductReleaseNotes('v3', releases);
		assert.deepEqual(headings(html), ['v3']);
		assert.match(html, /installed version is not in the Marketplace version list/);
		assert.match(html, /href="https:\/\/github.com\/example\/plugin\/releases"/);
		
		// Known non-semver tags still use the catalog's explicit ordering.
		page.product.versions = ['spring', 'winter', 'fall'];
		page.installed.marketplace.version = 'fall';
		var custom = page.product.versions.map(tag_name => ({ tag_name, body: 'Changes.' }));
		assert.deepEqual(headings(page.getProductReleaseNotes('spring', custom)), ['spring', 'winter']);
	},
	
	async function test_marketplace_missing_release_notes(test) {
		// The installed tag need not be in GitHub's response to establish a range.
		var page = createMarketplace('v0');
		var html = page.getProductReleaseNotes('v3', [releases[1], { tag_name: 'v1', body: ' \n' }]);
		assert.deepEqual(headings(html), ['v3', 'v2', 'v1']);
		assert.equal((html.match(/No release notes provided/g) || []).length, 2);
		assert.match(html, /Some release notes are unavailable/);
		assert.match(html, /View release history on GitHub/);
		
		// Empty bodies keep a heading without claiming the fetched release is missing.
		html = page.getProductReleaseNotes('v1', [{ tag_name: 'v1', body: '' }]);
		assert.deepEqual(headings(html), ['v1']);
		assert.match(html, /No release notes provided/);
		assert.doesNotMatch(html, /unavailable/);
		
		// Missing selected releases also get a heading, placeholder and history link.
		page.installed = null;
		html = page.getProductReleaseNotes('v3', [releases[0]]);
		assert.deepEqual(headings(html), ['v3']);
		assert.match(html, /No release notes provided/);
		assert.match(html, /View release history on GitHub/);
	},
	
	async function test_marketplace_no_github_releases(test) {
		// Plugins without any GitHub Releases need only one plain placeholder,
		// for both first installs and upgrades, including unknown installed tags.
		[null, 'v1', 'custom-build'].forEach( function(current) {
			var page = createMarketplace(current);
			var html = page.getProductReleaseNotes('v3', []);
			assert.equal(html, '(No release notes provided.)');
		} );
	},
	
	async function test_marketplace_safe_separate_release_notes(test) {
		// Keep untrusted headings escaped, HTML inert and unsafe links filtered.
		var page = createMarketplace('v1');
		var html = page.getProductReleaseNotes('v3', [
			{ tag_name: 'v3', name: '<img src=x onerror=alert(1)>', body: '<script>alert(1)</script>\n\n[unsafe](javascript:alert(1))\n\n```\nunclosed fence' },
			{ tag_name: 'v2', name: 'v2', body: '**Intermediate release.**' }
		]);
		assert.deepEqual(headings(html), ['v3: &lt;img src=x onerror=alert(1)&gt;', 'v2']);
		assert.doesNotMatch(html, /<img|<script|href="javascript:/);
		assert.match(html, /<strong>Intermediate release\.<\/strong>/);
		assert.match(html, /<\/code><\/pre>\s*<\/div><\/section><section/);
	},
	
	async function test_marketplace_release_page_size(test) {
		// Both fresh installations and the fallback make one request for 50 releases.
		var shipped = JSON.parse(fs.readFileSync(Path.join(__dirname, '../../sample_conf/config.json'), 'utf8'));
		var util = new Util();
		util.config = { get() { return {}; } };
		[shipped.marketplace, util.getMarketplaceConfig()].forEach( function(config) {
			assert.equal(new URL(config.product_releases_url).searchParams.get('per_page'), '50');
		} );
		
		// Keep explicitly configured URLs intact for custom Marketplace installations.
		var custom_url = 'https://example.com/releases?count=75';
		util.config = { get() { return { product_releases_url: custom_url }; } };
		assert.equal(util.getMarketplaceConfig().product_releases_url, custom_url);
	}
	
];
